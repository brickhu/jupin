import { describe, expect, it } from 'vitest'

import { renderWordColors, wordScoreTierOf, wordToneOf, WORD_TONES } from './word-colors'

/**
 * ⭐ 逐词色阶（2026-12-22 定）：每 10 分一档，0–90 共十档。
 *   0–9.99 → 0、10–19.99 → 10 … 89.99 → 80、≥90（含 100）→ 90。
 */
describe('wordScoreTierOf / wordToneOf —— 词分 → 0–90 档位', () => {
  it('⭐ 0/10/20/…/90 的边界：floor 到十位、最高 90、非有限分不给档', () => {
    expect(wordScoreTierOf(5)).toBe(0)
    expect(wordScoreTierOf(9.99)).toBe(0)
    expect(wordScoreTierOf(10)).toBe(10)
    expect(wordScoreTierOf(19.99)).toBe(10)
    expect(wordScoreTierOf(20)).toBe(20)
    expect(wordScoreTierOf(29.99)).toBe(20)
    expect(wordScoreTierOf(60)).toBe(60)
    expect(wordScoreTierOf(84.99)).toBe(80)
    expect(wordScoreTierOf(85)).toBe(80)
    expect(wordScoreTierOf(89.99)).toBe(80)
    expect(wordScoreTierOf(90)).toBe(90)
    expect(wordScoreTierOf(100)).toBe(90)
    expect(wordScoreTierOf(Number.NaN)).toBeNull()
    expect(wordScoreTierOf(Number.POSITIVE_INFINITY)).toBeNull()
    expect(wordScoreTierOf(Number.NEGATIVE_INFINITY)).toBeNull()
  })

  it('⭐ 十档色阶：variant=score-N，hex 镜像 uno.config 的 score.N', () => {
    expect(WORD_TONES.map((t) => t.tier)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90])
    expect(WORD_TONES.map((t) => t.variant)).toEqual([
      'score-0', 'score-10', 'score-20', 'score-30', 'score-40',
      'score-50', 'score-60', 'score-70', 'score-80', 'score-90',
    ])
    expect(WORD_TONES.map((t) => t.hex)).toEqual([
      '#E40400', '#F44431', '#F17941', '#F3985F', '#F0C368',
      '#DADCC5', '#D6FA83', '#A2FA3F', '#75F72B', '#34CF00',
    ])
    expect(wordToneOf(5)).toMatchObject({ tier: 0, variant: 'score-0', hex: '#E40400' })
    expect(wordToneOf(10)).toMatchObject({ tier: 10, variant: 'score-10', hex: '#F44431' })
    expect(wordToneOf(90)).toMatchObject({ tier: 90, variant: 'score-90', hex: '#34CF00' })
    expect(wordToneOf(96)).toMatchObject({ tier: 90, variant: 'score-90' })
    expect(wordToneOf(Number.NaN)).toBeNull()
  })
})

describe('renderWordColors —— 所有词块共用同一条色阶（实际词分）', () => {
  it('⭐ 按实际分数取档：5→score-0、10→score-10、19.99→score-10、55→score-50、90→score-90', () => {
    const views = renderWordColors('five ten twenty fifty ninety', [
      { word: 'five', score: 5 },
      { word: 'ten', score: 10 },
      { word: 'twenty', score: 19.99 },
      { word: 'fifty', score: 55 },
      { word: 'ninety', score: 90 },
    ])
    expect(views.map((w) => w.variant)).toEqual(['score-0', 'score-10', 'score-10', 'score-50', 'score-90'])
    expect(views.map((w) => w.color)).toEqual(['#E40400', '#F44431', '#F44431', '#DADCC5', '#34CF00'])
  })

  it('没有该词评分 / 非有限分数 ⇒ 不上色（不冒充 0 分档）', () => {
    const views = renderWordColors('one two three', [
      { word: 'one', score: Number.NaN },
      { word: 'two', score: 60 },
    ])
    expect(views[0]).toMatchObject({ text: 'one', variant: '', color: '' })
    expect(views[1]).toMatchObject({ text: 'two', variant: 'score-60', color: '#D6FA83' })
    expect(views[2]).toMatchObject({ text: 'three', variant: '', color: '' })
  })
})
