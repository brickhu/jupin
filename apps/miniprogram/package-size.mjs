/**
 * 小程序包体统计（纯函数，build.mjs 与单测共用）。
 *
 * 主包 = 不属于任何分包 root 的文件；分包 = app.json subpackages 各自 root 下的文件。
 * `.map` 是 watch 调试 sourcemap（build.mjs 只在 WATCH 产出），不属于发布代码包，
 * 不参与 2 MiB 上限与文件排行 —— 否则未压缩 JS 的 sourcemap 会把正常 dev:mp 直接拦死。
 * ⚠️ 输出每一包大小 + 最大的 8 个文件，方便一眼看出主包又胖回去了。
 */
export const PACKAGE_LIMIT = 2 * 1024 * 1024

/**
 * @param {{ rel: string, bytes: number }[]} files dist 下全部文件
 * @param {string[]} roots app.json 声明的分包 root
 */
export function summarizePackageSizes(files, roots) {
  const subs = new Map()
  for (const r of roots) subs.set(r, { root: r, bytes: 0, files: 0 })
  const main = { bytes: 0, files: 0 }
  const counted = []
  const sourcemap = { bytes: 0, files: 0 }

  for (const f of files) {
    if (f.rel.endsWith('.map')) {
      sourcemap.bytes += f.bytes
      sourcemap.files += 1
      continue
    }
    counted.push(f)
    const root = roots.find((r) => f.rel === r || f.rel.startsWith(r + '/'))
    const bucket = root ? subs.get(root) : main
    bucket.bytes += f.bytes
    bucket.files += 1
  }

  const total = {
    bytes: counted.reduce((sum, f) => sum + f.bytes, 0),
    files: counted.length,
  }
  const largest = counted
    .slice()
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8)
  const over = []
  if (main.bytes > PACKAGE_LIMIT) over.push({ label: '主包', bytes: main.bytes })
  for (const e of subs.values()) {
    if (e.files > 0 && e.bytes > PACKAGE_LIMIT) {
      over.push({ label: `分包 ${e.root}`, bytes: e.bytes })
    }
  }

  return {
    main,
    subpackages: [...subs.values()].filter((e) => e.files > 0),
    total,
    largest,
    sourcemap,
    over,
  }
}
