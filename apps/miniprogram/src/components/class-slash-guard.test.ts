import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../', import.meta.url))

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, '')
}

/**
 * ⚠️ `text-primary/50` 这种类名在 WXML 字面量里是安全的：build 会把 `/` 改写成 `_sl_`。
 *    但 **TS 动态字符串不会被改写** —— 运行时类名仍是 `/`，WXSS 选择器却是 `_sl_`，
 *    结果样式静默失效。这个守卫只允许 slash 类出现在 WXML / 测试里。
 */
describe('WXML 类名 —— 动态 TS 里不许出现 slash 透明度类', () => {
  it('src 下的业务 TS 没有 text-/bg-/border- 的 /alpha 字面量', () => {
    const bad: string[] = []
    const re = /(?:text|bg|border)-[a-z][a-z0-9-]*\/\d{1,3}/g
    for (const p of walk(SRC)) {
      if (!p.endsWith('.ts') || p.endsWith('.test.ts')) continue
      for (const [i, line] of stripComments(readFileSync(p, 'utf8')).split('\n').entries()) {
        if (re.test(line)) bad.push(`${relative(SRC, p)}:${i + 1}  ${line.trim()}`)
        re.lastIndex = 0
      }
    }
    expect(bad, '动态类名不会被 build 改写，改用 WXML 字面量或 opacity-*：\n' + bad.join('\n')).toEqual([])
  })
})
