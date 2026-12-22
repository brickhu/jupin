import { describe, expect, it } from 'vitest'

import { scoreClassOf, scoreLevelOf } from './score-colors'

/**
 * ⭐ 总分四档（shared 的 wordLevel）；逐词 0–90 十档见 word-colors.test.ts：
 *    <40 bad / 40–59 low / 60–84 normal / ≥85 high。
 */
describe('scoreLevelOf / scoreClassOf', () => {
  it('四档边界', () => {
    expect(scoreLevelOf(0)).toBe('bad')
    expect(scoreLevelOf(39.99)).toBe('bad')
    expect(scoreLevelOf(40)).toBe('low')
    expect(scoreLevelOf(59.99)).toBe('low')
    expect(scoreLevelOf(60)).toBe('normal')
    expect(scoreLevelOf(84.99)).toBe('normal')
    expect(scoreLevelOf(85)).toBe('high')
    expect(scoreLevelOf(100)).toBe('high')
  })

  it('格式化总分 → text-score-*；空 / — / 非数字 → 继承', () => {
    expect(scoreClassOf('98.7')).toBe('text-score-high')
    expect(scoreClassOf('50')).toBe('text-score-low')
    expect(scoreClassOf('20')).toBe('text-score-bad')
    expect(scoreClassOf('70')).toBe('text-score-normal')
    expect(scoreClassOf('—')).toBe('')
    expect(scoreClassOf('')).toBe('')
    expect(scoreClassOf(Number.NaN)).toBe('')
  })
})
