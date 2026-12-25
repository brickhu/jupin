import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import { rawTheme } from '../../uno.config.mjs'

const SRC = fileURLToPath(new URL('../', import.meta.url))

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const rpxOf = (v: string): number => Number(/^(\d+(?:\.\d+)?)rpx$/.exec(v)?.[1] ?? NaN)
/** fontSize 的 rpx → token 名（from rawTheme，换设计刻度不需要改这里） */
const FONT_BY_RPX = new Map<number, string>(
  Object.keys(rawTheme.fontSize).map((k) => {
    const tuple = rawTheme.fontSize[k] as [string, string]
    return [rpxOf(tuple[0]), k]
  }),
)

const toRpx = (n: string, unit: string): number => (unit === 'px' ? Number(n) * 2 : Number(n))

/** 剥掉 HTML / 块 / 行注释，保留换行以给出正确行号 */
function stripComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/gm, (m, p: string) => p + m.slice(p.length).replace(/[^\n]/g, ' '))
}

const SOURCE = walk(SRC).filter(
  (p) =>
    p.endsWith('.wxml') ||
    (p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('.d.ts')),
)

/**
 * ⭐ 精确字号走 theme 的 text-*（xxs / xs / sm / md / lg / xl / display）。
 *    `text-*` 自带主题行高；需要不同行高再叠 `leading-*`。
 *    ⚠️ `text-[24rpx]`、旧 `text-24rpx`、`text-[length:var(--fontSize-*)]`
 *       都是在 theme 刻度之外另抄一份数值 —— 值是碰巧相等也不行。
 *    不在刻度上的字号（如 26rpx）仍可写任意值。
 */
describe('字号 —— 能用 theme 刻度的必须走 text-* token', () => {
  it('WXML / TS 不再出现能映射到 fontSize token 的任意值或旧 rpx 写法', () => {
    const bad: string[] = []
    const push = (file: string, code: string, index: number, msg: string) => {
      const line = code.slice(0, index).split('\n').length
      bad.push(`${relative(SRC, file)}:${line}  ${msg}`)
    }
    for (const file of SOURCE) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const m of code.matchAll(/(?<![\w-])text-\[(?:length:)?(\d+(?:\.\d+)?)(rpx|px)\](?![\w-])/g)) {
        const token = FONT_BY_RPX.get(toRpx(m[1] ?? '0', m[2] ?? 'rpx'))
        if (token) push(file, code, m.index ?? 0, `${m[0]} → 应写 text-${token}`)
      }
      for (const m of code.matchAll(/(?<![\w-])text-\[length:var\(--fontSize-[a-z]+\)\](?![\w-])/g)) {
        push(file, code, m.index ?? 0, `${m[0]} → 应直接写 text-* token`)
      }
      for (const m of code.matchAll(/(?<![\w-])text-(\d+(?:\.\d+)?)rpx(?![\w./%-])/g)) {
        const token = FONT_BY_RPX.get(Number(m[1]))
        if (token) push(file, code, m.index ?? 0, `${m[0]} → 应写 text-${token}（旧数字写法不是 token）`)
      }
    }
    expect(bad, '改用 fontSize token（text-xs / text-sm / text-md …）：\n' + bad.join('\n')).toEqual([])
  })
})
