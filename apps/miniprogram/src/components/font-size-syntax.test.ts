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

/**
 * ⭐ 精确字号走 theme 的 text-*；需要改行高再叠 leading-*。
 *    `text-[length:var(--fontSize-sm)]` 只改字号、不带行高，属于绕路写法。
 */
describe('字号 —— 精确值走 text-*', () => {
  it('WXML 不再出现精确 fontSize 的 arbitrary 写法', () => {
    const bad: string[] = []
    const re = /text-\[length:var\(--fontSize-(?:xs|sm|base|lg|xl)\)\]/
    for (const p of walk(SRC)) {
      if (!p.endsWith('.wxml')) continue
      for (const [i, line] of readFileSync(p, 'utf8').split('\n').entries()) {
        if (re.test(line)) bad.push(`${relative(SRC, p)}:${i + 1}  ${line.trim()}`)
      }
    }
    expect(bad, '改用 text-xs/sm/base/lg/xl，行高用 leading-* 覆盖：\n' + bad.join('\n')).toEqual([])
  })
})
