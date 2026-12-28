import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * ⚠️⚠️ 这些用例存在的理由：图标是**生成**出来的（`tools/iconfont/build.mjs` → `src/icons.wxss`），
 *    而生成物坏了**不会有任何报错** —— 页面上只是"那块空白"或"图标一大一小"。
 *    两次真实事故都栽在这类静默错误上：
 *      · 字体时代画布写错 → 字形被裁成一块碎片（看着像箭头）；
 *      · MDI/Clarity 画布不同却没归一 → 同一个字号下一个撑满、一个缩小。
 *    所以这里把生成物的**不变量**钉住：名单 ↔ 类名 ↔ mask ↔ viewBox。
 */
const HERE = fileURLToPath(new URL('.', import.meta.url))
const WXSS = readFileSync(HERE + 'icons.wxss', 'utf8')
const CACHE = JSON.parse(readFileSync(HERE + '../../../tools/iconfont/icons.json', 'utf8'))
const NAMES = readFileSync(HERE + 'lib/icon-names.ts', 'utf8')

/**
 * 从生成的 wxss 里抠出 `{ 图标名: [mask 的 data URI, …] }`。
 * ⚠️ 现在每条规则只在 `--ui-icon` 里存一份 data URI，两个 mask 属性都读这个变量。
 */
function masksOf(wxss: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const rule = /\.ui-icon-([a-z0-9-]+)\s*\{([^}]*)\}/g
  for (const m of wxss.matchAll(rule)) {
    const cls = m[1] as string
    /** `.ui-icon-fill` 不是图标，是颜色层 */
    if (cls === 'fill') continue
    const body = m[2] as string
    out.set(cls, [...body.matchAll(/url\("(data:image\/svg\+xml,[^"]+)"\)/g)].map((u) => u[1] as string))
  }
  return out
}

const masks = masksOf(WXSS)
const nameList = [...NAMES.matchAll(/^ {2}'([a-z0-9-]+:[a-z0-9-]+)',/gm)].map((m) => m[1] as string)

/**
 * ⚠️⚠️ **类名要用生成物里的 `ICON_CLASSES`，不能从 iconify 名现算**（2026-10-15 修）。
 *
 *    类名**不总是**"冒号后面那一段"：写了 `as` 别名的图标不是
 *    （`local:heart-fill` 的类名是 `heart-solid`，不是 `heart-fill`）。
 *    原来这里现算 ⇒ 与 wxss 里真实定义的类名对不上，测试红、而**真机上是图标静默不画**。
 *    ⭐ `ICON_CLASSES` 与 `ICON_NAMES` **同序**（同一个 ICONS 数组生成）——
 *      下面的 viewBox 那条就是靠这个同序关系拿到集合画布的。
 */
const classList = (() => {
  const body = /export const ICON_CLASSES = \[([^\]]*)\] as const/.exec(NAMES)?.[1] ?? ''
  return [...body.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1] as string)
})()

describe('生成的图标样式（src/icons.wxss）', () => {
  it('⭐ 图标子集有预算：≤ 40 个 / ≤ 55KB（超了先评估复用或删旧）', () => {
    expect(classList.length).toBeLessThanOrEqual(40)
    expect(Buffer.byteLength(WXSS, 'utf8')).toBeLessThanOrEqual(55 * 1024)
  })

  it('⭐ 名单里的每个图标都有一条 mask，且没有多余的', () => {
    expect(classList.length, 'ICON_CLASSES 没解析出来').toBe(nameList.length)
    expect([...masks.keys()].sort()).toEqual([...classList].sort())
  })

  it('URL 编码的 data URI 能解回合法 SVG，且 viewBox 就是该集合自己的画布', () => {
    const bad: string[] = []
    /** ⚠️ 按**下标**配对：ICON_NAMES 与 ICON_CLASSES 同序（别名让两者不再是字符串关系） */
    for (let i = 0; i < nameList.length; i++) {
      const name = nameList[i] as string
      const cls = classList[i] as string
      const set = name.split(':')[0] as string
      /**
       * ⚠️ `local:*` 是**本地定制字形**（`根目录 .icons.json`），不在 Iconify 缓存里 ——
       *    它的画布由那个 SVG 自己决定，所以这里只校验"是一个正方形 viewBox"，
       *    不拿 Iconify 集合的画布去比。
       */
      const isLocal = set === 'local'
      const grid = isLocal ? null : CACHE.grids[set]
      const uris = masks.get(cls) ?? []
      if (uris.length !== 1) bad.push(`${cls}: mask data URI 应恰好一份（经 --ui-icon 复用），实际 ${uris.length} 份`)
      const body = new RegExp(`\\.ui-icon-${cls}\\s*\\{([^}]*)\\}`).exec(WXSS)?.[1] ?? ''
      if (!body.includes('-webkit-mask-image: var(--ui-icon)') || !body.includes('mask-image: var(--ui-icon)')) {
        bad.push(`${cls}: 两个 mask 属性都要读 --ui-icon`)
      }
      for (const uri of uris) {
        if (!uri.startsWith('data:image/svg+xml,')) bad.push(`${cls}: data URI 不是 URL 编码的 SVG`)
        const svg = decodeURIComponent(uri.slice('data:image/svg+xml,'.length))
        if (!svg.startsWith('<svg')) bad.push(`${cls}: 解出来不是 svg`)
        if (isLocal) {
          if (!/viewBox="0 0 (\d+) \1"/.test(svg)) bad.push(`${cls}: 本地图标的 viewBox 不是正方形`)
        } else if (!svg.includes(`viewBox="0 0 ${grid} ${grid}"`)) {
          bad.push(`${cls}: viewBox 不是 ${set} 的画布 ${grid}（会把图标裁掉/放大）`)
        }
        // mask 只看不透明度，颜色写死纯黑最确定
        if (/currentColor/.test(svg)) bad.push(`${cls}: SVG 里还留着 currentColor`)
      }
    }
    expect(bad).toEqual([])
  })

  it('⭐ 基类：1em 盒子 + mask 100%，颜色由内缩 1rpx 的 fill 提供（Skyline mask 内缩）', () => {
    const base = /\.ui-icon\s*\{([^}]*)\}/.exec(WXSS)?.[1] ?? ''
    expect(base).toContain('width: 1em')
    expect(base).toContain('height: 1em')
    expect(base).toContain('background-color: transparent')
    expect(base).toContain('overflow: hidden')
    expect(base).toContain('mask-size: 100% 100%')
    expect(base).toContain('-webkit-mask-size: 100% 100%')
    const fill = /\.ui-icon-fill\s*\{([^}]*)\}/.exec(WXSS)?.[1] ?? ''
    expect(fill).toContain('top: 1rpx')
    expect(fill).toContain('background-color: currentColor')
  })

  it('⚠️ 没有字体残留（换方案后不该再出现 @font-face / PUA 码位）', () => {
    expect(WXSS).not.toContain('@font-face')
    expect(WXSS).not.toContain('data:font')
    expect(WXSS).not.toMatch(/content:\s*'\\[0-9a-f]{4}'/)
  })

  /**
   * ⭐⭐ 守的是**「名字 → 类名」这条解析链**（2026-10-15 补，别名机制的守卫）。
   *
   * ⚠️⚠️ 出事的样子：`iconClassOf` 按"冒号后面那一段"现算类名，而某个图标写了 `as` 别名
   *    （`local:heart-fill` 的类名是 `heart-solid`）⇒ 拼出 `ui-icon-heart-fill`，
   *    而 wxss 里根本没有这个类 ⇒ **图标静默不画，只有一块空白**，控制台也不报错。
   *
   *    ⇒ 逐条把名单里每个名字解析一遍，断言它拼出来的类**在 wxss 里真的存在**。
   *      这条比"类名列表逐字相等"更强：它走的是**运行时真正用的那个函数**。
   */
  it('⭐⭐ 名单里每个名字都能解析成一个 wxss 里真实存在的类（别名解析链）', async () => {
    const mod = (await import('./lib/icon-names')) as {
      ICON_NAMES: readonly string[]
      iconClassOf: (n: string) => string
    }
    const missing: string[] = []
    for (const name of mod.ICON_NAMES) {
      const cls = mod.iconClassOf(name).replace(/^ui-icon-/, '')
      if (!cls || !masks.has(cls)) missing.push(name + ' → ' + (cls || '(空)'))
    }
    expect(missing, '这些名字解析出来的类在 icons.wxss 里不存在 ⇒ 真机上图标不画').toEqual([])
  })

  it('⭐ 别名确实生效（local:heart-fill 的类名是 heart-solid）', async () => {
    const mod = (await import('./lib/icon-names')) as {
      iconClassOf: (n: string) => string
    }
    expect(mod.iconClassOf('local:heart-fill')).toBe('ui-icon-heart-solid')
    expect(mod.iconClassOf('mdi:check')).toBe('ui-icon-check')
    // 没写别名的照旧是"冒号后面那一段"
    expect(mod.iconClassOf('mdi:chevron-right')).toBe('ui-icon-chevron-right')
  })

  /**
   * ⭐⭐ 守的是**「写进 WXML 的名字」必须是 iconify 原名**（2026-10-15 加）。
   *
   * ⚠️⚠️ `<ui-icon name="…">` / `<ui-button icon="…">` 的入参是 **iconify 名**
   *    （`local:heart-fill`），由 `isIconName()` 校验、`iconClassOf()` 转类名。
   *    写成**类名/别名**（`heart-solid`）会怎样：`isIconName` 判否 ⇒ **图标静默不画**，
   *    只留一块空白，控制台之外没有任何报错（这个仓库栽过好几次）。
   *    ⚠️ 别名（`as: 'heart-solid'`）只存在于 **CSS 类名**那一侧，不是 WXML 的入参。
   */
  /**
   * ⭐⭐ 新增界面**不许再手写图标**。
   *
   * ⚠️ 事故背景：导航栏的连战火焰曾经是一段手写 base64 SVG，绕过了 `.icons.json`
   *    / `icons.wxss` 的唯一名单 —— 图标明明有 36 个，却还有一个藏在 WXSS 里。
   *    这个守卫只放行 `lib/ring.ts`（进度环是数据图，不是图标）。
   */
  it('⭐ 页面 / 组件 / lib 里不许出现裸 SVG 图标（必须走 icons.wxss / ui-icon）', async () => {
    const { readdirSync, statSync, readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const roots = ['components', 'pages', 'lib', 'subpackages']
    const bad: string[] = []
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(wxml|ts|wxss)$/.test(p) && !p.endsWith('.test.ts')) {
          if (p.endsWith('/icons.wxss') || p.endsWith('/icon-names.ts') || p.endsWith('/ring.ts')) continue
          const src = readFileSync(p, 'utf8')
          if (/<svg\b/.test(src) || /data:image\/svg\+xml/.test(src)) {
            bad.push(p.slice(HERE.length))
          }
        }
      }
    }
    for (const r of roots) walk(HERE + r)
    expect(bad, '这些文件手写了 SVG 图标 —— 应加入 .icons.json / tools/iconfont/build.mjs 再生成').toEqual([])
  })

  it('⭐⭐ WXML 里的图标入参都是 iconify 原名（不是类名/别名）', async () => {
    const { ICON_NAMES } = (await import('./lib/icon-names')) as { ICON_NAMES: readonly string[] }
    const known = new Set(ICON_NAMES)
    const { readdirSync, statSync, readFileSync } = await import('node:fs')
    const { join } = await import('node:path')

    const files: string[] = []
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (p.endsWith('.wxml')) files.push(p)
      }
    }
    walk(HERE + 'components')
    walk(HERE + 'pages')
    walk(HERE + 'subpackages')

    const bad: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
      for (const m of src.matchAll(/<(ui-icon|ui-button)[^>]*?\b(name|icon)="([^"]+)"/g)) {
        const v = m[3] as string
        if (v.includes('{{')) continue
        if (!v.includes(':')) bad.push(f.slice(HERE.length) + ' → ' + v + '（缺集合前缀）')
        else if (!known.has(v)) bad.push(f.slice(HERE.length) + ' → ' + v + '（不在名单里）')
      }
    }
    expect(bad, '这些图标名真机上画不出来（只有一块空白）：').toEqual([])
  })
})
