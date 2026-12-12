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
 * ⭐ 固定值直接写最终 rpx（mb-[24rpx]），不要 calc(var(--spacing-*) + ...)。
 *    只有 env(safe-area) / 百分比 / 运行时变量才保留 calc。
 */
describe('WXML 间距/字号/圆角 —— 固定值直接写 rpx', () => {
  it('class 里不再用主题变量做算术', () => {
    const bad: string[] = []
    const re = /calc\(var\(--(?:spacing|fontSize|borderRadius)-/
    for (const p of walk(SRC)) {
      if (!p.endsWith('.wxml')) continue
      for (const [i, line] of readFileSync(p, 'utf8').split('\n').entries()) {
        for (const m of line.matchAll(/class="([^"]*)"/g)) {
          if (re.test(m[1] ?? '')) bad.push(`${relative(SRC, p)}:${i + 1}  ${m[0]}`)
        }
      }
    }
    expect(bad, '固定值应直接写 [24rpx]，只有 env/百分比/动态值才 calc：\n' + bad.join('\n')).toEqual([])
  })
})
