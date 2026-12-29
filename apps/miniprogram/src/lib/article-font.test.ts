import { describe, expect, it } from 'vitest'
import { articleFontRpx, translationLineCount, translationBoxMaxRpx, visualLineCount } from './article-font'

const W = 375
const H = 812
const NAV = 96
const base = { windowWidth: W, windowHeight: H, navTopPx: NAV }

function clamp(n: number): number {
  return Math.max(32, Math.min(80, Math.round(n)))
}

/** 改动前（只看正文）的旧字号公式，作为「没有译文时不要变」的基准 */
function legacyFont(text: string): number {
  const targetH = H * 0.38
  const textW = Math.max(120, W - 70)
  const len = Math.max(8, text.length)
  return clamp(Math.sqrt((targetH * textW) / (len * 0.5 * 1.35)) * (750 / W))
}

describe('句子屏字号 · 高度预算', () => {
  it('⭐ 没有译文时与旧公式同值（普通句子字号不因本次改动变化）', () => {
    for (const text of ['a'.repeat(100), 'a'.repeat(150), 'a'.repeat(200), 'Hello world.']) {
      expect(articleFontRpx({ ...base, text })).toBe(legacyFont(text))
    }
  })

  it('⭐⭐ 长译文 + 长署名 ⇒ 字号变小，词块区把译文的高度让出来', () => {
    const text = 'a'.repeat(200)
    const without = articleFontRpx({ ...base, text })
    const longOnly = articleFontRpx({ ...base, text, translation: '中'.repeat(200) })
    const longWithAuthor = articleFontRpx({ ...base, text, translation: '中'.repeat(200), author: 'A'.repeat(50) })
    expect(longOnly).toBeLessThan(without)
    expect(longWithAuthor).toBeLessThan(longOnly)
  })

  it('⭐⭐ 字号缩到下限后仍不放过真（极端长译文仍保留最小字号 32 / 上限 80）', () => {
    expect(articleFontRpx({ ...base, text: 'a'.repeat(200), translation: '中'.repeat(300), author: 'A'.repeat(50) })).toBe(32)
    expect(articleFontRpx({ ...base, text: 'short' })).toBe(80)
  })

  it('⭐ 超过 5 个单词上限 64rpx；5 个及以内仍可到 80rpx', () => {
    expect(articleFontRpx({ ...base, text: 'One two three four five.' })).toBe(80)
    expect(articleFontRpx({ ...base, text: 'One two three four five six.' })).toBe(64)
    expect(
      articleFontRpx({
        ...base,
        text: 'Always remember that you are absolutely unique. Just like everyone else.',
      }),
    ).toBe(64)
    /** 纯标点 token 不算单词（wordCountOf 口径） */
    expect(articleFontRpx({ ...base, text: 'One two three four five — six' })).toBe(64)
  })

  it('窗口尺寸拿不到时退回 62（不让页面崩）', () => {
    expect(articleFontRpx({ ...base, text: 'abc', windowWidth: 0, windowHeight: 0 })).toBe(62)
  })

  it('没有署名 / 没有译文都不多扣高度', () => {
    const text = 'a'.repeat(200)
    expect(articleFontRpx({ ...base, text, translation: '中'.repeat(200), author: '' }))
      .toBe(articleFontRpx({ ...base, text, translation: '中'.repeat(200) }))
    expect(articleFontRpx({ ...base, text, translation: '', author: 'Rumi' })).toBe(articleFontRpx({ ...base, text }))
  })
})

describe('译文折行估算', () => {
  it('空串 0 行；短句 1 行；全角按 1em 折行', () => {
    expect(visualLineCount('', 618, 28)).toBe(0)
    expect(visualLineCount('你好', 618, 28)).toBe(1)
    expect(translationLineCount('中'.repeat(23), null)).toBe(2)
  })

  it('⭐⭐ 署名是独立的 inline-block：一行放得下同行，放不下整块折到下一行', () => {
    /** 15 个全角 +「 — Rumi」（3.3em + 0.35em 间距）仍在 22.07em 的行宽内 ⇒ 同行 */
    expect(translationLineCount('中'.repeat(15), 'Rumi')).toBe(1)
    /** 20 个全角只剩 2em，放不下整块署名 ⇒ 署名折到第 2 行（不是把破折号 / 名字拆开） */
    expect(translationLineCount('中'.repeat(20), 'Rumi')).toBe(2)
    expect(translationLineCount('中'.repeat(20), null)).toBe(1)
    /** 署名本身比整行还长 ⇒ 折到下一行后块内再折行 */
    expect(translationLineCount('中'.repeat(15), 'A'.repeat(40))).toBe(3)
  })

  it('⭐⭐ 译文容器的 max-height 随行数增长：有 author 时比无 author 更大，且不会写死 400', () => {
    const t = '中'.repeat(20)
    const noAuthor = translationBoxMaxRpx(t, null, 52)
    const withAuthor = translationBoxMaxRpx(t, 'Rumi', 52)
    expect(withAuthor).toBeGreaterThan(noAuthor)
    expect(translationBoxMaxRpx('长'.repeat(200), 'Rumi', 46)).toBeGreaterThan(400)
  })

  it('⭐ 译文行高按 1.6（28rpx × 1.6 = 44.8rpx）算：一行文案 + 1 行余量 = 90rpx', () => {
    expect(translationBoxMaxRpx('中'.repeat(15), null, 52)).toBe(90)
  })

  it('没有译文 ⇒ max-height 0', () => {
    expect(translationBoxMaxRpx('', 'Rumi', 52)).toBe(0)
  })
})
