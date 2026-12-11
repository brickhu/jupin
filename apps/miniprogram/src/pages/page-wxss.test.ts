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
 * ⭐ 页面级样式已经全部工具类化 —— 页面目录下不再允许任何 WXSS。
 *    safe-area 遮罩收进 app.wxss 的全局 `.safe-bottom`（唯一来源）。
 */
describe('页面级 UnoCSS 化', () => {
  it('⭐ 页面目录下没有 WXSS', () => {
    expect(files.sort()).toEqual([])
  })

  it('⭐ safe-area 遮罩只有 app.wxss 一份，且保留 constant/env 双声明', () => {
    const css = readFileSync(join(ROOT, '../app.wxss'), 'utf8')
    expect(css).toContain('.safe-bottom')
    expect(css).toContain('constant(safe-area-inset-bottom)')
    expect(css).toContain('env(safe-area-inset-bottom)')
  })
})
