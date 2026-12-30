import { describe, expect, it } from 'vitest'

import { normalizeInlineDashes } from './text-normalize'

describe('正文词内连接符规范化', () => {
  it('em/en dash 一律拆成空格', () => {
    expect(normalizeInlineDashes('how gracefully—and healthily—we will handle', () => false)).toBe(
      'how gracefully and healthily we will handle',
    )
    expect(normalizeInlineDashes('one–two', () => false)).toBe('one two')
  })

  it('ASCII hyphen：词典不认的粘词拆开，合法复合词保留', () => {
    expect(normalizeInlineDashes('gracefully-and', () => false)).toBe('gracefully and')
    expect(normalizeInlineDashes('"gracefully-and,"', () => false)).toBe('"gracefully and,"')
    expect(normalizeInlineDashes('mother-in-law', () => true)).toBe('mother-in-law')
    expect(normalizeInlineDashes('growth-driven', () => false)).toBe('growth driven')
  })

  it('不改没有连接符的文本与标点', () => {
    expect(normalizeInlineDashes('We are meant to outgrow ourselves; indeed.', () => false)).toBe(
      'We are meant to outgrow ourselves; indeed.',
    )
    expect(normalizeInlineDashes('「成长—自我」', () => false)).toBe('「成长—自我」')
  })
})
