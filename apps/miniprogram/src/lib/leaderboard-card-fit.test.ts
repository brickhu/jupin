import { describe, expect, it } from 'vitest'

import {
  fitSentenceFontRpx,
  LEADERBOARD_SENTENCE_MAX_FONT_RPX,
  LEADERBOARD_SENTENCE_MIN_FONT_RPX,
  leaderboardSentenceLineHeightRpx,
} from './leaderboard-card-fit'

describe('排行榜卡片句子区自适应字号', () => {
  it('短句可以用最大字号，长句自动缩小', () => {
    const short = [{ word: 'Hello' }, { word: 'world.' }]
    const long = 'There are seven things that will destroy us: wealth without work; pleasure without conscience; knowledge without character; religion without sacrifice; politics without principle; science without humanity; business without ethics.'.split(' ').map((word) => ({ word }))
    const shortSize = fitSentenceFontRpx(short, 594, 500)
    const longSize = fitSentenceFontRpx(long, 594, 500)
    expect(shortSize).toBe(LEADERBOARD_SENTENCE_MAX_FONT_RPX)
    expect(longSize).toBeLessThan(shortSize)
    expect(longSize).toBeGreaterThanOrEqual(LEADERBOARD_SENTENCE_MIN_FONT_RPX)
  })

  it('可用高度越矮，字号越小；宽屏更容易用大字号', () => {
    const parts = 'Always remember that you are absolutely unique.'.split(' ').map((word) => ({ word }))
    expect(fitSentenceFontRpx(parts, 594, 300)).toBeLessThanOrEqual(fitSentenceFontRpx(parts, 594, 500))
    expect(fitSentenceFontRpx(parts, 800, 400)).toBeGreaterThanOrEqual(fitSentenceFontRpx(parts, 594, 400))
  })

  it('极端长句缩到最小字号，尺寸无效时退回 46', () => {
    const huge = Array.from({ length: 120 }, () => ({ word: 'extraordinary' }))
    expect(fitSentenceFontRpx(huge, 200, 120)).toBe(LEADERBOARD_SENTENCE_MIN_FONT_RPX)
    expect(fitSentenceFontRpx([{ word: 'Hi' }], 0, 0)).toBe(46)
  })

  it('行高与字号保持 1.35 比例', () => {
    expect(leaderboardSentenceLineHeightRpx(46)).toBe(62)
    expect(leaderboardSentenceLineHeightRpx(20)).toBe(27)
  })
})
