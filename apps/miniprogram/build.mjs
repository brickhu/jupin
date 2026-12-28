/**
 * 小程序构建脚本。
 *
 * ⚠️ 小程序 + monorepo 有三个特有摩擦点（详见 AGENTS.md 第一节）：
 *   1. 小程序不解析 node_modules 依赖树 → workspace symlink 会让「构建 npm」失灵
 *   2. Worker 必须是单文件 → 不能 require 外部包，必须独立打包
 *   3. 无打包器 → WXML/WXSS/JSON 需单独拷贝
 *
 * 解法就是本文件：esbuild 打包（把 @jushuo/shared 打进去）+ 拷贝静态资源。
 *
 * ⭐ 另外它还负责**构建时注入配置**（见下面的 define）。
 *    小程序没有运行时环境变量（没有 process.env），
 *    部署坐标必须在构建时烘进包里 —— 但绝不能硬编码在源码里。
 */
import { loadEnv } from '../../tools/env.mjs'
import { build, context, transform } from 'esbuild'
import { cp, rm, mkdir, readdir, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from 'node:fs'
import { join, resolve, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGenerator } from 'unocss'

import unoConfig, {
  assertWxssSafe,
  collectWxmlClasses,
  collectWxssClasses,
  downgradeColorSyntax,
  escapeWxml,
  makeEscapeMap,
} from './uno.config.mjs'
import { lintDuplicateLine, lintMultilineText, lintWxSource, lintWxmlAngleChars } from './wxss-lint.mjs'
import { missingHandlers } from './wxml-handlers.mjs'

/**
 * ⭐ 环境变量统一从**仓库根**读（见 tools/env.mjs）。
 *   · .env       公用   —— MP_* 全在这里（三种模式的值要一起烘进包里，config.ts 运行时选）
 *   · .env.local 本地   —— FISH_API_KEY / FISH_PROXY_URL 这类只属于本机的密钥
 * ⚠️ 必须在读 process.env 之前执行（下面的 define 直接取进程变量）。
 */
loadEnv('local')

const WATCH = process.argv.includes('--watch')

// ⚠️ 所有路径都从**本文件位置**推导，不用相对 cwd 的写法。
//    因为这个脚本也会被 project.config.json 的 scripts.beforeCompile
//    钩子调用，而那个钩子的 cwd 不保证是本包目录。
const PKG_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(PKG_DIR, '../..')
const SRC = resolve(PKG_DIR, 'src')
/**
 * ⚠️ 产物落点可用 `BUILD_DIST` 覆盖 —— 给 build-atomic.mjs 用：先构建到 dist.tmp，
 *    **成功后再整体替换 dist/**。为什么必须这样见那个文件头：
 *    原来「先 rm -rf dist 再重建」，任何中途失败都会把 dist 留在
 *    「有 app.wxss、没有 uno.wxss」的半成品状态，而工具报的是**指向源码**的
 *    「path ./uno.wxss not found」—— 看起来像源码缺文件，实际是产物缺一块。
 */
const DIST = process.env.BUILD_DIST ? resolve(process.env.BUILD_DIST) : resolve(PKG_DIR, 'dist')
/** UnoCSS 产物落点 —— src/app.wxss 里 @import "./uno.wxss" 指的就是它 */
const UNO_OUT = resolve(DIST, 'uno.wxss')

// ----------------------------------------------------------------
// 配置已在文件顶部由 loadEnv('local') 读进 process.env
// （.env 公用 + .env.local 本地；真实环境变量优先，见 tools/env.mjs）
// ----------------------------------------------------------------

/**
 * 需要注入小程序的配置项。
 * ⚠️ 都是**部署坐标**（环境 ID / 服务名 / 地址），不是密钥 ——
 *    但依然属于配置：改环境不该改源码。
 */
const INJECT = {
  __MP_LOCAL_API_URL__: 'MP_LOCAL_API_URL',
  __MP_DEV_ENV_ID__: 'MP_DEV_ENV_ID',
  __MP_PROD_ENV_ID__: 'MP_PROD_ENV_ID',
  __MP_CLOUD_SERVICE__: 'MP_CLOUD_SERVICE',
  /** ⭐ tools/deploy-cloud.mjs 上传共享字体后写入根 .env（环境初始化），不是手填 */
  __MP_SHARE_FONT_URL_DEV__: 'MP_SHARE_FONT_URL_DEV',
  __MP_SHARE_FONT_URL_PROD__: 'MP_SHARE_FONT_URL_PROD',
}

/** 这几项缺失会让某个环境静默不可用，所以直接让构建失败而不是产出坏包 */
const REQUIRED = ['__MP_LOCAL_API_URL__', '__MP_DEV_ENV_ID__', '__MP_PROD_ENV_ID__', '__MP_CLOUD_SERVICE__']

const define = {}
const missing = []
for (const [token, envKey] of Object.entries(INJECT)) {
  const value = process.env[envKey] ?? ''
  if (!value && REQUIRED.includes(token)) missing.push(envKey)
  define[token] = JSON.stringify(value)
}

/**
 * ⭐ 构建时间戳 —— 会出现在真机自检报告里。
 *
 * 为什么需要它：真机报告和本地最后一次改动之间隔着「构建 → 打包 → 推到手机」好几步。
 * 报告里不带构建时间，就分不清跑的是哪一版代码。
 * 本项目已经因此困惑过一次：dist 修改时间 01:20:01、报告时间 01:20:09，差 8 秒，
 * 完全无法判断新增的微基准是没编进去、还是没跑到。
 */
define.__MP_BUILD_TIME__ = JSON.stringify(new Date().toISOString())

/**
 * ⭐ 画布用的自定义字体源：从 `fonts.wxss` 里取出同一份 base64（现在是 TTF，不是 WOFF2：
 *    wx.loadFontFace 文档建议 TTF/WOFF，WOFF2 低版本 iOS 不兼容；真机 Canvas 仍不命中时优先 TTF）。
 *    WXSS 的 @font-face 只作用于 UI；Canvas 2D 必须再 `wx.loadFontFace({ scopes:['native'] })`
 *    注册一次，否则英文会退回系统 serif —— 界面与分享卡会不一致。
 *    ⚠️ 不另存一份字体文件：这里直接复用 fonts.wxss 的 base64，保持单一来源。
 */
const FONT_WXSS = readFileSync(join(SRC, 'fonts.wxss'), 'utf8')
const FONT_BASE64 = FONT_WXSS.match(/base64,([^'"]+)/)?.[1] ?? ''
const FONT_MIME = FONT_WXSS.match(/data:([^;'"]+);base64,/)?.[1] ?? ''
define.__JUPIN_FONT_SOURCE__ = JSON.stringify(
  FONT_BASE64 && FONT_MIME ? `url("data:${FONT_MIME};charset=utf-8;base64,${FONT_BASE64}")` : '',
)

if (missing.length > 0) {
  console.error('❌ 缺少小程序构建配置：' + missing.join(', '))
  console.error('')
  console.error('   来源：根目录 .env（参考 .env.example 的「小程序端构建配置」一节）')
  console.error('   或 CI 里以同名环境变量注入。')
  console.error('')
  console.error('   ⚠️ 刻意让构建失败：这些值缺失会让对应环境静默连不上，比报错难查得多。')
  process.exit(1)
}


/**
 * ⚠️⚠️ 有状态的模块必须**外置**，不能被内联进每个页面。
 *
 *    小程序里每个页面的 JS 是**独立的模块作用域**：同一份源码被内联进
 *    index.js / reading.js / arena.js 之后，就有三份互不相干的 module state。
 *    于是「全局 store」根本不全局 ——
 *      朗读页写的是它自己那份，首页读的是另外一份，谁也看不见谁。
 *
 *    ⚠️ 症状极具误导性：**参与人数会更新，个人状态永远不动**。
 *      因为参与人数来自服务端卡片数据（各页面自己拉的），
 *      而个人状态来自那个「共享」store。看起来像「一半功能坏了」，其实是模块不共享。
 *
 *    dist/lib/store.js 本来就会单独产出（src 下每个 .ts 都是入口），
 *    所以只要让页面的 import 改走 require('../../lib/store.js') 即可：
 *    小程序按**解析后的路径**缓存模块，同一个文件只会被求值一次 —— 那才叫共享。
 *
 *    ⚠️ 只外置**有状态**的模块。@jushuo/shared 那些纯函数、常量、文本
 *      复制几份无所谓；有状态的复制几份就是几个世界。
 */
/** 递归列出目录下所有 .js 产物 */
function walkJs(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walkJs(p))
    else if (e.name.endsWith('.js')) out.push(p)
  }
  return out
}

/**
 * 外置模块在产物里的占位写法，真正的相对路径由 onEnd 按**产物文件的真实位置**回填。
 * 加前后双下划线是为了它绝不可能和真实 import 写法撞上。
 */
/**
 * ⭐ 外置占位符。现在**所有本地 .ts 模块**都外置（不只 stateful）——
 *    每个模块只产出一份，页面/组件用 require 共享，避免被 esbuild 内联成 N 份。
 * ⚠️ 有状态模块（store / player / audio/play …）仍然必须外置，否则全局状态会各存一份；
 *    assertSharedModulesExternal() 继续守这几条。
 */
const STATEFUL_MARK = '__jushuo_stateful__/'

const externalStateful = {
  name: 'external-local-modules',
  setup(build) {
    /**
     * ⭐⭐ 把**所有本地 .ts 模块**外置成运行时 require，而不是内联进每个入口。
     *
     * 为什么：只给可达模块建 entry 还不够 —— bundle:true 会把页面 import 的模块
     * 内联一份，而那个模块为了被运行时 require 还要单独产出一份，同一个文件在包里出现 N 份。
     * metafile 实测：tags.ts 16 份、share-card-export 12 份。
     *
     * ⚠️ `@jushuo/shared` 单独走一个 vendor（lib/shared-vendor.ts），
     *    否则它仍会被打进每个 require 它的模块。
     * ⚠️ 占位符在 onEnd 按**产物文件的真实位置**回填相对路径 —— 不能按 importer 位置算
     *    （importer 可能已被内联到别的目录，见下面旧注释的 upload.ts 事故）。
     */
    const SHARED_ALIAS = '@jushuo/shared'
    const SHARED_VENDOR = 'lib/shared-vendor'

    build.onResolve({ filter: /.*/ }, (args) => {
      if (!args.importer) return null

      if (args.path === SHARED_ALIAS) {
        // vendor 自己用相对路径直连 packages/shared，不会走到这里
        return { path: STATEFUL_MARK + SHARED_VENDOR, external: true }
      }

      if (!args.path.startsWith('.')) return null
      const abs = resolve(dirname(args.importer), args.path)
      /**
       * ⚠️ 目录 import（`../playback`、`../content`）也要走外置：
       *    只查 abs / abs.ts 会落空，esbuild 随后把目录 index.ts 内联进每个引用者，
       *    既重复又可能让有状态模块悄悄变成两份。这里显式解析到 index.ts。
       */
      const hit =
        existsSync(abs) && statSync(abs).isDirectory()
          ? existsSync(join(abs, 'index.ts'))
            ? join(abs, 'index.ts')
            : null
          : existsSync(abs + '.ts')
            ? abs + '.ts'
            : existsSync(abs)
              ? abs
              : null
      if (!hit || !hit.endsWith('.ts')) return null
      if (hit.endsWith('.d.ts') || isTestFile(hit)) return null

      const rel = relative(SRC, hit).replace(/\\/g, '/')
      if (rel.startsWith('..')) return null // packages/shared 等交给 vendor 打包
      return { path: STATEFUL_MARK + rel.replace(/\.ts$/, ''), external: true }
    })

    build.onEnd(() => {
      if (!existsSync(DIST)) return
      for (const file of walkJs(DIST)) {
        const src = readFileSync(file, 'utf8')
        if (!src.includes(STATEFUL_MARK)) continue
        const fixed = src.replace(
          new RegExp('require\\("' + STATEFUL_MARK + '([^"]+)"\\)', 'g'),
          (_all, key) => {
            let rel = relative(dirname(file), resolve(DIST, key + '.js')).replace(/\\/g, '/')
            if (!rel.startsWith('.')) rel = './' + rel
            return 'require("' + rel + '")'
          },
        )
        if (fixed !== src) writeFileSync(file, fixed)
      }
    })
  },
}
const common = {
  bundle: true,                 // ⭐ 把 @jushuo/shared 打进去
  platform: 'neutral',
  /**
   * ⚠️⚠️ 绝不能调到 es2020 及以上。
   *
   * 小程序真机引擎对 ES2020 语法的支持**不保证**（project.config.json 里 es6/enhance
   * 虽然开着，但那是**开发者工具的降级**，上传与真机路径不保证一致 —— 不能当保证）。
   * `??`（空值合并）与 `?.`（可选链）一旦漏进产物，
   * 真机解析时直接抛 `SyntaxError: Unexpected token ?`，而模拟器不报 —— 已经真实踩过。
   *
   * 为什么是 es2017 而不是更低：esbuild 无法把 async/await 降级到 ES5，
   * 而 es2017 原生就有 async/await，同时会把 ?? / ?. 降级掉。
   *
   * 下面 assertNoModernSyntax() 会在构建后复查，别绕过它。
   */
  target: 'es2017',
  format: 'cjs',                // 小程序用 CommonJS
  /**
   * ⭐ 不要把中文写回 `\\uXXXX`：默认 ascii 会让 8000+ 个中文字符各占 6 字节，
   *    实测多出约 24 KiB。UTF-8 输出真机可直接解析，target 仍是 es2017。
   */
  charset: 'utf8',
  /**
   * ⭐ 发布构建**必须压缩**：之前每个页面都是未压缩产物，主包 1.6MB+。
   *    esbuild 的 minify 只改局部变量 / 空白，**不会重命名 Page / Component 的
   *    方法名**（它们是对象属性），所以 WXML 的 bindtap 仍然找得到。
   *    watch 模式不压缩：保留可读产物，方便开发者工具里断点。
   */
  minify: !WATCH,
  sourcemap: WATCH,
  logLevel: 'warning',
  define,                       // ⭐ 构建时注入配置
  // ⚠️ alias 的值也必须是**绝对路径** —— esbuild 是按 cwd 解析 alias 的，
  //    写成相对路径时，换个 cwd 调用就会「Could not resolve」。
  alias: {
    '@jushuo/shared': resolve(ROOT, 'packages/shared/src/index.ts'),
  },
}

/**
 * 递归收集 .ts 入口。
 * ⚠️ 必须排除 .d.ts —— 否则会被编译成一堆空的 .d.js。
 *    这里用手写遍历而不是 fs.glob，避免依赖 Node 版本。
 */
/**
 * ⚠️ ⚠️ 必须排除测试文件。
 *
 * 原因不是「多打一个文件」这么轻 —— 测试文件会**被当成页面入口**打进小程序：
 *   · 它们 import vitest，而 vitest 会拉进 expect-type 等一堆 Node 依赖，
 *     构建直接报 "Could not resolve"
 *   · 即便侥幸打进去，包里也会多出一份测试代码 —— 小程序包是有体积上限的
 *   · 它们常用顶层 await，而我们的 target 是 es2017，写到一半就炸
 * 这个坑本项目的 store.test.ts 真实踩过一次，别再放开。
 */
function isTestFile(name) {
  return /\.(test|spec)\.[cm]?[jt]s$/.test(name)
}

async function collectByExt(dir, exts) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await collectByExt(p, exts)))
    } else if (
      exts.some((e) => entry.name.endsWith(e)) &&
      !entry.name.endsWith('.d.ts') &&
      !isTestFile(entry.name)
    ) {
      out.push(p)
    }
  }
  return out
}

/**
 * ⭐ 只收集从页面 / 组件 / app.ts 真正可达的 `.ts`。
 *
 * ⚠️ 以前把所有 `.ts` 都当 entry：没人 import 的旧模块、只被测试引用的纯函数
 *    也会产出到 dist，白占主包（实测约 14 KiB）。这里从 app.json 的页面 +
 *    usingComponents + TS 的静态 import 做一次可达性闭包；漏掉的模块会让
 *    `assertRequiresResolve()` 报错，不会静默漏文件。
 */
async function collectReachableEntries() {
  const app = JSON.parse(readFileSync(join(SRC, 'app.json'), 'utf8'))
  const tsQueue = []
  const jsonQueue = []
  const seenTs = new Set()
  const seenJson = new Set()

  const addTs = (p) => {
    if (!p.startsWith(SRC + sep)) return
    if (!p.endsWith('.ts') || p.endsWith('.d.ts') || isTestFile(p)) return
    if (!existsSync(p)) return
    if (seenTs.has(p)) return
    seenTs.add(p)
    tsQueue.push(p)
  }
  const addJson = (p) => {
    if (!p.startsWith(SRC + sep)) return
    if (!p.endsWith('.json') || !existsSync(p) || seenJson.has(p)) return
    seenJson.add(p)
    jsonQueue.push(p)
  }
  /** 解析一个相对/绝对模块基址：支持 `.ts`、目录 `index.ts`、同名 `.json` */
  const addModule = (base) => {
    if (existsSync(base + '.ts')) addTs(base + '.ts')
    if (existsSync(base + '.json')) addJson(base + '.json')
    if (existsSync(base) && statSync(base).isFile() && base.endsWith('.ts')) addTs(base)
    if (existsSync(base) && statSync(base).isDirectory() && existsSync(join(base, 'index.ts'))) {
      addTs(join(base, 'index.ts'))
    }
  }
  const addPage = (page) => {
    addTs(join(SRC, page + '.ts'))
    addJson(join(SRC, page + '.json'))
  }

  addTs(join(SRC, 'app.ts'))
  /** shared 的唯一 vendor 永远要产出（业务模块运行时 require 它） */
  addTs(join(SRC, 'lib', 'shared-vendor.ts'))
  addJson(join(SRC, 'app.json'))
  for (const page of app.pages || []) addPage(page)
  for (const pkg of app.subpackages || app.subPackages || []) {
    for (const page of pkg.pages || []) addPage(pkg.root + '/' + page)
  }

  while (tsQueue.length > 0 || jsonQueue.length > 0) {
    while (jsonQueue.length > 0) {
      const jsonFile = jsonQueue.pop()
      const json = JSON.parse(readFileSync(jsonFile, 'utf8'))
      for (const ref of Object.values(json.usingComponents || {})) {
        if (typeof ref !== 'string' || ref.startsWith('plugin://')) continue
        const base = ref.startsWith('/')
          ? join(SRC, ref.slice(1))
          : resolve(dirname(jsonFile), ref)
        addModule(base)
      }
    }
    while (tsQueue.length > 0) {
      const tsFile = tsQueue.pop()
      const src = readFileSync(tsFile, 'utf8')
      for (const m of src.matchAll(/\b(?:import|export)\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
        if (/^type\b/.test((m[1] || '').trim())) continue
        const spec = m[2]
        if (!spec.startsWith('.')) continue
        addModule(resolve(dirname(tsFile), spec))
      }
      for (const m of src.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1]
        if (!spec.startsWith('.')) continue
        addModule(resolve(dirname(tsFile), spec))
      }
    }
  }

  return [...seenTs].sort()
}

/**
 * 复核产物里没有残留 ES2020+ 语法。
 *
 * ⚠️ 为什么值得单独做一道检查：这类问题**只在真机上炸、模拟器完全正常**，
 *    而且报错信息是 `invalid file: xxx.js` 这种离根因很远的形式，
 *    排查成本极高。宁可构建期就拦下来。
 */
function assertNoModernSyntax() {
  const BANNED = [
    [/\?\?/, '?? 空值合并（ES2020）'],
    // ⚠️ 必须排除 `cond?.97:...` 这种写法：esbuild 压缩三元 `cond ? 0.97 : x` 会生成它，
    //    但 JS 里 `?.` 后面跟数字**不是**可选链（`a?.5:1` 解析成三元），曾经误报一次。
    [/\?\.[A-Za-z_$[(]/, '?. 可选链（ES2020）'],
    [/\bglobalThis\b/, 'globalThis（ES2020）'],
    [/\?\?=/, '??= 空值赋值（ES2021）'],
    [/\|\|=/, '||= 逻辑或赋值（ES2021）'],
    [/&&=/, '&&= 逻辑与赋值（ES2021）'],
  ]
  const hits = []
  for (const entry of walkDist(DIST)) {
    if (!entry.endsWith('.js')) continue
    const code = stripLiterals(readFileSync(entry, 'utf8'))
    for (const [re, label] of BANNED) {
      if (re.test(code)) hits.push(`${relative(DIST, entry)} 含 ${label}`)
    }
  }
  if (hits.length > 0) {
    console.error('❌ 产物里残留了 ES2020+ 语法（真机引擎会解析失败）：')
    for (const h of hits) console.error('   · ' + h)
    console.error('')
    console.error('   Worker 是独立 JS 上下文，不走开发者工具转译 —— 见 build.mjs 里 target 的注释。')
    process.exit(1)
  }
}

/** 粗略剥掉字符串字面量与注释，避免扫描误报 */
function stripLiterals(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')

    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``')
}

/** 递归列出目录下所有文件 */
function walkDist(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkDist(p))
    else out.push(p)
  }
  return out
}

/**
 * 拷贝 WXML / WXSS / JSON / 图片等静态资源。
 * `lib/vendor/three` 整目录不复制（许可证在同级 THREE-LICENSE.txt）：Three 的 JS 已经由
 * esbuild 编进 `subpackages/flashies/components/flashies-three/three-bundle.js` 分包；
 * 原始 three.module.js 再复制一份会白白多 1.2 MiB。
 */
const THREE_VENDOR_SRC = join(SRC, 'lib', 'vendor', 'three')
async function copyAssets() {
  await cp(SRC, DIST, {
    recursive: true,
    filter: (p) =>
      !p.endsWith('.ts') &&
      !isTestFile(p) &&
      !p.endsWith('.md') &&
      !p.startsWith(THREE_VENDOR_SRC),
  })
}

// ----------------------------------------------------------------
// UnoCSS → dist/uno.wxss
// ----------------------------------------------------------------
let unoGen = null

/**
 * 生成原子类 WXSS。
 *
 * ⚠️ 为什么是「构建期扫源码 → 生成静态 WXSS」而不是运行时方案：
 *    **WXML 不能调用 JS**，所以 stylex.props() 这类必须先在 JS 里算出类名
 *    再塞进模板的方案，在小程序里都得额外搭一层 data 桥接。
 *    UnoCSS 全程在构建期跑，产物就是一份普通 WXSS，运行时零开销。
 *
 * ⚠️ 同时扫 .wxml 和 .ts，不能只扫 wxml：
 *    类名写在模板里是主流用法，但 class="{{ok ? 'text-ok' : 'text-bad'}}"
 *    这种**条件类名只会出现在 .ts 里**，只扫 wxml 会让它们静默失效
 *    （表现是「这个类怎么写都不生效」，没有任何报错）。
 */
async function buildUnoCss() {
  unoGen ??= await createGenerator(unoConfig)

  const files = await collectByExt(SRC, ['.wxml', '.ts'])
  const source = files.map((f) => readFileSync(f, 'utf8')).join('\n')

  const { css, matched } = await unoGen.generate(source, { preflights: true })

  /**
   * ⭐ 暗色：**不需要在这里补任何规则** —— 颜色工具类的值已经是 `var(--tk-*)`，
   *    浅/暗两套只在 uno.config.mjs 的 preflights 里各写一次（媒体查询覆盖变量）。
   * ⚠️ 仍然要在 downgradeColorSyntax 之前完成（UnoCSS 产物本身可能是 Color 4 写法）。
   */
  const out = downgradeColorSyntax(css)
  assertWxssSafe(out) // ⚠️ 产物不合规直接让构建失败，别留到真机上才发现
  await writeFile(UNO_OUT, out, 'utf8')

  console.log(
    `[uno] ${files.length} 个源文件 → ${matched.size} 个候选 → uno.wxss ${(out.length / 1024).toFixed(1)} KiB`,
  )
  return makeEscapeMap(matched)
}

/**
 * ⭐ 把 dist 里 WXML 的类名改写成与 WXSS 选择器一致的形式。
 *
 * ⚠️ 漏掉这一步的后果是**静默失效**：UnoCSS 生成的是 .pb-_lfl_60rpx_lfr_，
 *    而 WXML 里写的是 class="pb-[60rpx]" —— 类名对不上，样式不生效，
 *    构建不报错、开发者工具也不报错。详见 uno.config.mjs 的 makeEscapeMap()。
 *
 * ⚠️ 改写的是 **dist 里的副本**，src 始终保持自然写法（class="pb-[60rpx]"）。
 */
async function escapeWxmlClasses(map) {
  if (map.size === 0) return 0
  let total = 0
  for (const file of await collectByExt(DIST, ['.wxml'])) {
    const { code, hits } = escapeWxml(readFileSync(file, 'utf8'), map)
    if (hits > 0) {
      await writeFile(file, code, 'utf8')
      total += hits
    }
  }
  if (total > 0) console.log(`[uno] 改写 WXML 类名 ${total} 处（与 WXSS 选择器对齐）`)
  return total
}

/**
 * ⚠️⚠️ WXSS / WXML 的**结构**检查（规则与理由见 wxss-lint.mjs）。
 *
 * 查三件事：反引号、注释配平、花括号配平。两次真实事故都栽在这里：
 *   ① 注释里写了个反引号 → 模拟器报 [ WXSS 文件编译错误] unexpected
 *   ② 一次编辑把注释块的开头吃掉了 → 同样是编译错误，而构建仍然打印「完成」
 *
 * ⚠️ 为什么必须在**构建期**拦：esbuild / tsc 都不碰 wxss，
 *    build.mjs 原来也只查「类名有没有定义」—— 这两类错跑一百遍构建都碰不到，
 *    只有在微信开发者工具里才会炸，而那时人已经在看页面了。
 */
/**
 * ⚠️⚠️ WXML 里绑的事件名，同名 .ts 里必须真的有那个方法（规则与理由见 wxml-handlers.mjs）。
 *
 * 绑一个不存在的方法时**既不报错也不跳转**，用户点了完全没反应 ——
 * 真实事故：user-sheet.wxml 写了 catchtap="onOpenEnergy"，而 .ts 里没有它
 * （那次编辑只落到了 WXML 上），用户的原话是「能量文字点不动」。
 *
 * ⚠️ tsc 只看 .ts、类名检查只看 class 属性，所以构建原来完全碰不到这类错。
 */
async function assertHandlersExist() {
  const bad = []
  for (const file of await collectByExt(SRC, ['.wxml'])) {
    const ts = file.replace(/\.wxml$/, '.ts')
    if (!existsSync(ts)) continue
    const miss = missingHandlers(readFileSync(file, 'utf8'), readFileSync(ts, 'utf8'))
    for (const name of miss) bad.push(relative(SRC, file) + '  →  ' + name)
  }
  if (bad.length > 0) {
    console.error('❌ WXML 里绑了这些事件，但同名 .ts 里没有对应方法（点了会没反应）：')
    for (const b of bad) console.error('   · ' + b)
    console.error('')
    console.error('   这种错不报错、不跳转、控制台最多一行 warning —— 所以必须在这里拦住。')
    process.exit(1)
  }
}

async function assertWxSourceValid() {
  const bad = []
  for (const ext of ['.wxss', '.wxml']) {
    for (const file of await collectByExt(SRC, [ext])) {
      const text = readFileSync(file, 'utf8')
      for (const p of lintWxSource(text)) {
        bad.push(relative(SRC, file) + ':' + p.line + '  →  ' + p.what)
      }
      // ⭐ 下面两条只对 WXML 有意义
      if (ext !== '.wxml') continue
      for (const p of lintMultilineText(text)) {
        bad.push(relative(SRC, file) + ':' + p.line + '  →  ' + p.what)
      }
      for (const p of lintDuplicateLine(text)) {
        bad.push(relative(SRC, file) + ':' + p.line + '  →  ' + p.what)
      }
      /** ⭐ 裸的 `<` 会让整个 WXML 编译失败（构建期查不出来，开发者工具才炸） */
      for (const p of lintWxmlAngleChars(text)) {
        bad.push(relative(SRC, file) + ':' + p.line + '  →  ' + p.what)
      }
    }
  }
  if (bad.length > 0) {
    console.error('❌ WXSS / WXML 有问题（小程序编译器会直接报错，整个样式文件不生效）：')
    for (const b of bad) console.error('   · ' + b)
    console.error('')
    console.error('   改法：反引号用「」代替；注释块的开头结尾要成对；')
    console.error('         <text> 的内容要紧贴标签（别另起一行，<text> 保留换行）；')
    console.error('         文本里的比较符号写成「低于 / 大于」；删掉重复的那一行。')
    process.exit(1)
  }
}

/**
 * ⭐ 复查：WXML 里用到的**每一个**类名，都能在某份 WXSS 里找到定义。
 *
 * ⚠️ 为什么值得单独做一道：类名写错一个字母（`flx` / `flxe`）、
 *    或者转义漏了一处，表现都是**那条样式静默不生效** ——
 *    不报错、不警告，只能靠肉眼在真机上看出来。这类 bug 排查成本极高。
 *
 * 比较对象是 **dist 里所有 .wxss**（含手写的 app.wxss），
 * 所以它查的是「有没有死类」，**不是**强制你必须用工具类。
 */
async function assertClassesResolve() {
  const defined = new Set()
  for (const file of await collectByExt(DIST, ['.wxss'])) {
    for (const cls of collectWxssClasses(readFileSync(file, 'utf8'))) defined.add(cls)
  }

  /**
   * ⭐ externalClasses 是**宿主传进来的类名**，组件自己的 WXSS 里本来就不该有定义。
   *    从源码组件声明里收集，检查时跳过；否则每用一次外部定制就误报死类。
   */
  const external = new Set()
  for (const file of await collectByExt(SRC, ['.ts'])) {
    const code = readFileSync(file, 'utf8')
    for (const block of code.matchAll(/externalClasses\s*:\s*\[([^\]]*)\]/g)) {
      for (const m of (block[1] ?? '').matchAll(/['"]([^'"]+)['"]/g)) external.add(m[1])
    }
  }

  const missing = []
  for (const file of await collectByExt(DIST, ['.wxml'])) {
    for (const cls of collectWxmlClasses(readFileSync(file, 'utf8'))) {
      if (external.has(cls)) continue
      if (!defined.has(cls)) missing.push(`${relative(DIST, file)}  →  ${cls}`)
    }
  }

  if (missing.length > 0) {
    console.error('❌ WXML 里用了以下类名，但没有任何 WXSS 定义它们（样式会静默失效）：')
    for (const m of missing) console.error('   · ' + m)
    console.error('')
    console.error('   常见原因：类名拼错 / 该工具类没被 UnoCSS 扫到 / 转义映射漏了。')
    process.exit(1)
  }
  console.log(`[wxss] ${defined.size} 个类名定义，WXML 引用全部有对应样式`)
}

/**
 * ⭐ 发布构建统一压缩 WXSS（用 esbuild 的 CSS minifier）。
 *    之前只有 JS 被压缩，WXSS 靠开发者工具的上传设置兜底：
 *    dist 统计偏大（约 18 KiB），且 watch / 非工具环境不压缩。
 *    watch 模式保留可读产物，方便断点。
 */
async function minifyDistWxss() {
  let before = 0
  let after = 0
  let files = 0
  for (const file of await collectByExt(DIST, ['.wxss'])) {
    const code = readFileSync(file, 'utf8')
    const out = await transform(code, { loader: 'css', minify: true })
    before += Buffer.byteLength(code)
    after += Buffer.byteLength(out.code)
    if (out.code !== code) {
      await writeFile(file, out.code, 'utf8')
      files++
    }
  }
  console.log(
    `[wxss] 压缩 ${files} 个文件：${(before / 1024).toFixed(1)} KiB → ${(after / 1024).toFixed(1)} KiB`,
  )
}

/**
 * ⭐⭐ **产物里的 WXML 不留注释**（用户 2026-09 报的：界面上看到了工程备注）。
 *
 * ⚠️⚠️ 为什么必须做这一步，而不是靠"注释本来就不显示"：
 *    小程序编译器对 WXML 注释的处理**不是删掉**——它可能留成文本节点/空白节点，
 *    于是注释里那句「⇒ 别看着这块少了一行又加回来」就有机会**显示在页面上**。
 *    这类东西在界面上出现一次，用户对整页的信任就掉一截。
 * ⚠️ 源码里**照旧保留注释**（那份留给改代码的人看）；这里只处理 dist 里的副本。
 * ⚠️ 顺序要在 escapeWxmlClasses **之后**：那一步靠正则找 class 属性，
 *    注释先删掉只是少扫一点，但放在后面能保证"注释里的 class"也不会被误当成引用。
 */
async function stripWxmlComments() {
  let removed = 0
  for (const file of await collectByExt(DIST, ['.wxml'])) {
    const code = readFileSync(file, 'utf8')
    const next = code.replace(/<!--[\s\S]*?-->/g, '')
    if (next !== code) {
      await writeFile(file, next, 'utf8')
      removed++
    }
  }
  if (removed > 0) console.log(`[wxml] 从 ${removed} 个产物文件里删掉注释（源码保留）`)
}

/** 静态资源全套：拷贝 → 生成 WXSS → 改写 WXML 类名 → **删注释** → 复查类名 */
async function syncStaticAssets() {
  await assertWxSourceValid()
  await assertHandlersExist()
  await copyAssets()
  const map = await buildUnoCss()
  await escapeWxmlClasses(map)
  await stripWxmlComments()
  await assertClassesResolve()
  if (!WATCH) await minifyDistWxss()
}

/**
 * watch 模式下静态资源变更要重新同步。
 * esbuild 的 watch 只管 .ts → .js，WXML/WXSS 完全不碰，所以这里得自己盯。
 */
function watchStaticAssets() {
  let timer = null
  watch(SRC, { recursive: true }, (_evt, file) => {
    if (!file || !/\.(wxml|wxss|json|ts)$/.test(file)) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      syncStaticAssets().catch((err) => console.error('[uno] 重新生成失败：' + err.message))
    }, 50)
  })
  console.log('[uno] 监听 wxml/wxss/json/ts 变更…')
}

/**
 * ⚠️⚠️ 构建后复查：有状态模块**没有被内联进页面**。
 *
 *    这类回归**不报错、不崩**，只会让「全局 store」悄悄变回每页一份 ——
 *    症状是「参与人数更新了，个人状态不动」这种一半好一半坏的样子，
 *    极难从现象倒推。所以必须在构建期钉死。
 *
 *    判据：页面里**用了**共享模块的导出，就必须**require 了它**。
 *    只有页面自己持有一份副本时，才会出现「用了但没有 require」。
 */
function assertSharedModulesExternal() {
  // [模块名, 它的若干导出标识符]
  // ⚠️ 每个模块给**多个**标识符，是因为不同引用方用到的导出不一样：
  //    页面用 arenaOf，而 nav-bar 只用 getState —— 只认一个的话，
  //    组件那一份被内联时这条断言根本不会触发。
  /** [name, markers, 允许的 require 路径] —— player / audio/play 也经 lib/playback/index.js 统一出口 */
  const shared = [
    ['store', ['arenaOf', 'applyProfile', 'getState'], ['lib/store.js']],
    ['api/client', ['submitReading', 'fetchMe'], ['lib/api/client.js']],
    /**
     * ⚠️ 播放器与它的下层必须只有一份（用户 2026-12-05「全局控制不了」）：
     *    被内联时 `nav-bar` 调用的 `enterOverlay()` 作用在它自己那份播放器上，
     *    首页那份收不到 ⇒ 浮层开着、声音照放，而类型检查/构建/测试全绿。
     */
    ['player', ['enterOverlay', 'pauseByUser', 'playTrack'], ['lib/player.js', 'lib/playback/index.js']],
    ['audio/play', ['createInnerAudioContext'], ['lib/audio/play.js', 'lib/playback/index.js']],
  ]
  const problems = []

  // ⚠️ **组件也要查**：nav-bar 的头像、user-sheet 的战绩都读着同一个 store。
  //    只查 pages 的话，组件那份被内联进来时这条断言完全看不见 ——
  //    而症状和页面那份一模一样（跨页面状态又变成各存各的），一样难查。
  const roots = [resolve(DIST, 'pages'), resolve(DIST, 'components'), resolve(DIST, 'subpackages')].filter((d) => existsSync(d))

  for (const file of roots.flatMap((d) => walkJs(d))) {
    const src = readFileSync(file, 'utf8')
    for (const [name, markers, requires] of shared) {
      if (!markers.some((m) => src.includes(m))) continue
      if (requires.some((r) => src.includes(r))) continue
      problems.push(
        relative(DIST, file) +
          ' 用了 ' + name + ' 却没 require 它 —— 被内联了' +
          '\n     后果：「全局」state 会变成每个页面一份，跨页面共享静默失效' +
          '\n     修法：见 build.mjs 里 externalStateful 插件的说明',
      )
    }
  }

  if (problems.length > 0) {
    console.error('')
    console.error('❌ 有状态模块被内联进了页面 / 组件：')
    for (const p of problems) console.error('   · ' + p)
    console.error('')
    process.exit(1)
  }
}

/**
 * 产物里**每一条相对 require 都必须指向真实存在的文件**。
 *
 * ⚠️ 小程序的 require 不做扩展名补全，也不做目录索引：
 *    路径写错的后果不是「功能降级」，而是**页面直接打不开**。
 *    而这类错误 esbuild 不会报（外置路径是原样写进产物的），
 *    tsc 更不会报（源码里的写法是对的），测试也全绿。
 *
 *    真实踩过：externalStateful 按 importer 自己的位置算相对路径，
 *    而 importer 被内联进了页面 —— 于是朗读页 require 了一个不存在的文件，
 *    构建成功、测试全绿、页面白屏。这条断言就是为它加的。
 */
function assertRequiresResolve() {
  const problems = []

  for (const file of walkJs(DIST)) {
    const src = readFileSync(file, 'utf8')

    // 占位符没被回填 → 说明 onEnd 没跑到，产物里留着一条谁也解析不了的 require
    if (src.includes(STATEFUL_MARK)) {
      problems.push(relative(DIST, file) + ' 里还留着未回填的外置模块占位符 ' + STATEFUL_MARK)
      continue
    }

    for (const m of src.matchAll(/require\("(\.[^"]*)"\)/g)) {
      if (!existsSync(resolve(dirname(file), m[1]))) {
        problems.push(relative(DIST, file) + ' require("' + m[1] + '") → 文件不存在')
      }
    }
  }

  if (problems.length > 0) {
    console.error('')
    console.error('❌ 产物里有解析不了的 require（页面会直接打不开）：')
    for (const p of problems) console.error('   · ' + p)
    console.error('')
    process.exit(1)
  }
}

/**
 * ⭐ 包体统计 + 微信单包 2 MiB 上限守卫（构建期就拦，不等真机传不上去）。
 *
 * 主包 = 不属于任何分包 root 的文件；分包 = app.json subpackages 各自 root 下的文件。
 * 重组件（three-bundle / 三个 3D 模型 / HUD）在 `subpackages/flashies` 里，靠
 * 「分包异步化 + 占位组件」加载；主包只剩轻量页面/组件代码。
 * ⚠️ 输出每一包大小 + 最大的 8 个文件，方便一眼看出主包又胖回去了。
 */
const PACKAGE_LIMIT = 2 * 1024 * 1024
function reportPackageSizes() {
  const app = JSON.parse(readFileSync(join(DIST, 'app.json'), 'utf8'))
  const roots = (app.subpackages || app.subPackages || []).map((s) => String(s.root || '')).filter(Boolean)
  const subs = new Map()
  for (const r of roots) subs.set(r, { bytes: 0, files: 0 })
  const main = { bytes: 0, files: 0 }
  const all = []
  for (const f of walkDist(DIST)) {
    const rel = relative(DIST, f).replace(/\\/g, '/')
    const bytes = statSync(f).size
    all.push({ rel, bytes })
    const root = roots.find((r) => rel === r || rel.startsWith(r + '/'))
    if (root) {
      const e = subs.get(root)
      if (e) {
        e.bytes += bytes
        e.files += 1
      }
    } else {
      main.bytes += bytes
      main.files += 1
    }
  }
  const kib = (n) => (n / 1024).toFixed(1) + ' KiB'
  const mib = (n) => (n / 1048576).toFixed(3) + ' MiB'
  const total = all.reduce((a, s) => a + s.bytes, 0)
  console.log(`[size] 主包 ${kib(main.bytes)}（${mib(main.bytes)}，${main.files} 文件）`)
  for (const r of roots) {
    const e = subs.get(r)
    if (e && e.files > 0) console.log(`[size] 分包 ${r} ${kib(e.bytes)}（${e.files} 文件）`)
  }
  console.log(`[size] 总计 ${kib(total)}（${mib(total)}，${all.length} 文件）`)
  console.log(
    '[size] 最大的 8 个文件：' +
      all
        .slice()
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 8)
        .map((s) => `${s.rel} ${kib(s.bytes)}`)
        .join(' · '),
  )
  const over = []
  if (main.bytes > PACKAGE_LIMIT) over.push('主包 ' + mib(main.bytes))
  for (const [r, e] of subs) if (e.files > 0 && e.bytes > PACKAGE_LIMIT) over.push('分包 ' + r + ' ' + mib(e.bytes))
  if (over.length > 0) {
    console.error('❌ 包体超过微信单包 2 MiB 上限：' + over.join('、'))
    console.error('   修法：把重代码 / 资源挪进分包（参考 subpackages/flashies 的组件分包），不要删业务功能。')
    process.exit(1)
  }
}

async function run() {
  await rm(DIST, { recursive: true, force: true })
  await mkdir(DIST, { recursive: true })

  const env = Object.fromEntries(Object.entries(INJECT).map(([t, k]) => [k, process.env[k] ?? '']))
  console.log('[build] 注入配置：' + JSON.stringify(env))

  const entryPoints = await collectReachableEntries()
  if (entryPoints.length === 0) throw new Error('未找到任何 .ts 入口')
  console.log(`[build] ${entryPoints.length} 个入口`)

  if (WATCH) {
    const ctx = await context({
      ...common,
      plugins: [externalStateful],
      entryPoints,
      outdir: DIST,
      outbase: SRC,
    })
    await ctx.watch()
    console.log('[build] watching…')
  } else {
    await build({ ...common, plugins: [externalStateful], entryPoints, outdir: DIST, outbase: SRC })
  }

  await syncStaticAssets()
  assertNoModernSyntax()
  assertSharedModulesExternal()
  assertRequiresResolve()
  reportPackageSizes()

  if (WATCH) watchStaticAssets()
  console.log(WATCH ? '[build] 初始构建完成，等待变更…' : '[build] ✅ 完成 → dist/')
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
