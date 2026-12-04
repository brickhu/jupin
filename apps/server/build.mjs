/**
 * 服务端构建：esbuild 打成**单文件**。
 *
 * ⭐ 为什么不用 tsc 直接产出：
 *   tsconfig.base.json 是 moduleResolution: 'bundler'，产出的相对导入**不带 .js 扩展名**，
 *   Node 的 ESM 解析器直接跑不起来（ERR_MODULE_NOT_FOUND）。
 *   再加上 @jushuo/shared 的 main 指向 ./src/index.ts（TS 源码），
 *   Node 也无法从 node_modules 里加载 .ts。
 *   → 整个仓库打包成一个 .mjs，两者一并解决。
 *
 * ⭐ 顺带的好处：运行镜像不需要 node_modules、不需要 pnpm，
 *   体积从几百 MB 降到几十 MB，云托管冷启动（缩容到 0 后首次请求）更快。
 */
import { execSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { build } from 'esbuild'

/**
 * ⭐ **构建指纹**（2026-12-04 加）—— 烤进产物，`/health` 回显。
 *
 * ⚠️ 为什么必须有：云上的部署是**控制台流水线**在跑（`ci.yml` 明确不部署），
 *    从仓库这边看不到它到底发没发、发的是哪个提交。
 *    以前判断"部署成功没有"只能靠猜 —— 现在 `GET /health` 直接告诉你
 *    `build.sha` 与 `build.at`：对不上就是没发成功，一眼就能看出来。
 */
const sha = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
})()
const builtAt = new Date().toISOString()

await rm('dist', { recursive: true, force: true })

const result = await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: true,
  minify: false,
  metafile: true,
  define: {
    __BUILD_SHA__: JSON.stringify(sha),
    __BUILD_AT__: JSON.stringify(builtAt),
  },
  // ⚠️ 不外部化任何 npm 包：连 node_modules 都不需要进镜像。
  //    CJS 依赖内部的 require() 靠 createRequire 兜住。
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
  logLevel: 'info',
})

const bytes = Object.values(result.metafile.outputs)[0]?.bytes ?? 0
console.log(`✅ dist/index.mjs  ${(bytes / 1024 / 1024).toFixed(2)} MB   构建 ${sha} @ ${builtAt}`)
