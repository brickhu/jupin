import { describe, expect, it } from 'vitest'

import { normalizeTips } from './content'

describe('normalizeTips —— 学习建议收口', () => {
  it('只认 reading / grammar；空文本和未知 kind 丢掉', () => {
    expect(
      normalizeTips([
        { kind: 'reading', text: '  a  ' },
        { kind: 'grammar', text: 'b' },
        { kind: 'grammar', text: '   ' },
        { kind: 'other', text: 'c' },
        null,
      ]),
    ).toEqual([
      { kind: 'reading', text: 'a' },
      { kind: 'grammar', text: 'b' },
    ])
  })

  it('⭐ 两类各 5 条（共 10 条）都保留：上限从 6 提到 10', () => {
    const v = [
      ...Array.from({ length: 5 }, (_, i) => ({ kind: 'reading', text: 'r' + i })),
      ...Array.from({ length: 5 }, (_, i) => ({ kind: 'grammar', text: 'g' + i })),
    ]
    expect(normalizeTips(v)).toHaveLength(10)
  })

  it('⭐ 每类最多 5 条：多出来的丢掉', () => {
    const v = Array.from({ length: 7 }, (_, i) => ({ kind: 'reading', text: 'r' + i })).concat(
      Array.from({ length: 6 }, (_, i) => ({ kind: 'grammar', text: 'g' + i })),
    )
    const out = normalizeTips(v)
    expect(out.filter((t) => t.kind === 'reading')).toHaveLength(5)
    expect(out.filter((t) => t.kind === 'grammar')).toHaveLength(5)
  })
})
