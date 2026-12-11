import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('./', import.meta.url))
const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (name.endsWith('.wxss')) files.push(relative(ROOT, p))
  }
}
walk(ROOT)

/**
 * ⭐ 页面级样式已经全部工具类化 —— 只允许一个例外：
 *    `index/index.wxss` 的 `.safe-bottom`（例外 ④：constant/env 双声明）。
 * ⚠️ 其它页面再写 WXSS = 又回到手写语义类，守门直接红。
 */
describe('页面级 UnoCSS 化', () => {
  it('⭐ 只允许 index 的 safe-area 例外', () => {
    expect(files.sort()).toEqual(['index/index.wxss'])
  })

  it('⭐ safe-area 必须保留 constant/env 双声明', () => {
    const css = readFileSync(join(ROOT, 'index/index.wxss'), 'utf8')
    expect(css).toContain('constant(safe-area-inset-bottom)')
    expect(css).toContain('env(safe-area-inset-bottom)')
    expect((css.match(/^\./gm) ?? []).length, '页面 WXSS 又长出了语义类').toBe(1)
  })
})
