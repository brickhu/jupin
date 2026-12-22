import { describe, expect, it } from 'vitest'

import { renderWordColors, wordScoreTierOf, wordToneOf, WORD_TONES } from './word-colors'

/**
 * ⭐ 逐词色阶（2026-12-22 定）：每 10 分一档，0–90 共十档。
 *   按界面显示的整数词分（Math.round）取档：0–9 → 0、10–19 → 10 … ≥90 → 90。
 */
describe('wordScoreTierOf / wordToneOf —— 词分 → 0–90 档位', () => {
  it('⭐ 按显示整数分四舍五入后再取十档；60 与 65同档、59.711 显示 60 也同档', () => {
    expect(wordScoreTierOf(5)).toBe(0)
    expect(wordScoreTierOf(9.4)).toBe(0)
    expect(wordScoreTierOf(9.5)).toBe(10) // 显示 10
    expect(wordScoreTierOf(9.99)).toBe(10)
    expect(wordScoreTierOf(10)).toBe(10)
    expect(wordScoreTierOf(19.4)).toBe(10)
    expect(wordScoreTierOf(19.5)).toBe(20) // 显示 20
    expect(wordScoreTierOf(20)).toBe(20)
    expect(wordScoreTierOf(29.99)).toBe(30)
    expect(wordScoreTierOf(59.4)).toBe(50)
    expect(wordScoreTierOf(59.5)).toBe(60) // 显示 60
    expect(wordScoreTierOf(59.711)).toBe(60) // 用户报的 60 / 65 同色
    expect(wordScoreTierOf(60)).toBe(60)
    expect(wordScoreTierOf(65)).toBe(60)
    expect(wordScoreTierOf(69.4)).toBe(60)
    expect(wordScoreTierOf(69.5)).toBe(70) // 显示 70
    expect(wordScoreTierOf(84.99)).toBe(80)
    expect(wordScoreTierOf(85)).toBe(80)
    expect(wordScoreTierOf(89.4)).toBe(80)
    expect(wordScoreTierOf(89.5)).toBe(90) // 显示 90
    expect(wordScoreTierOf(89.99)).toBe(90)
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
  it('⭐ 按显示整数词分取档：5→score-0、10→score-10、19.4→score-10、55→score-50、59.711 与 65→score-60', () => {
    const views = renderWordColors('simplicity sixtyfive five ten twenty fifty', [
      { word: 'simplicity', score: 59.711 },
      { word: 'sixtyfive', score: 65 },
      { word: 'five', score: 5 },
      { word: 'ten', score: 10 },
      { word: 'twenty', score: 19.4 },
      { word: 'fifty', score: 55 },
    ])
    expect(views.map((w) => w.variant)).toEqual(['score-60', 'score-60', 'score-0', 'score-10', 'score-10', 'score-50'])
    expect(views.map((w) => w.color)).toEqual(['#D6FA83', '#D6FA83', '#E40400', '#F44431', '#F44431', '#DADCC5'])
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
