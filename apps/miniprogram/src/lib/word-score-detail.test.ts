import { describe, expect, it } from 'vitest'

import type { ArticleWordItem, WordScore } from '@jushuo/shared'

import {
  dpLabelOf,
  emptyWordScoreDetail,
  wordScoreDetailsOf,
  wordScoreViewOf,
} from './word-score-detail'

const meta = (ipa: string, stress: -1 | 0 | 1) =>
  ({ text: '', ipa, stress }) as unknown as ArticleWordItem

const score = (patch: Partial<WordScore> & { word: string; score: number }): WordScore => ({
  dp: 'normal',
  startMs: 0,
  endMs: 0,
  ...patch,
})

describe('wordScoreDetailsOf —— 整句逐词明细', () => {
  it('⭐ 按原文词序对齐：引擎多出一个插入词，后面的词也不会错位', () => {
    const text = 'Hello there, hello.'
    const scored = [
      score({ word: 'hello', score: 95.4, startMs: 10, endMs: 100, badPhones: ['θ'] }),
      score({ word: 'um', score: 30, dp: 'insertion' }),
      score({ word: 'there', score: 72.6 }),
      score({ word: 'hello', score: 88.2 }),
    ]
    const details = wordScoreDetailsOf(text, scored, [
      meta('/həˈloʊ/', 1),
      meta('/ðer/', 0),
      meta('/həˈloʊ/', -1),
    ])

    expect(details.map((d) => d.word)).toEqual(['Hello', 'there,', 'hello.'])
    expect(details.map((d) => d.score)).toEqual([95, 73, 88])
    expect(details.map((d) => d.stress)).toEqual(['重读', '普通', '弱读'])
    expect(details[0]).toMatchObject({
      ipa: '/həˈloʊ/',
      dp: 'normal',
      startMs: 10,
      endMs: 100,
      badPhones: ['θ'],
    })
  })

  it('⭐ 对不上的词 / 没有逐词结果 ⇒ score = -1（不猜分）', () => {
    const details = wordScoreDetailsOf('Hello world', [score({ word: 'hello', score: 99 })], [])
    expect(details[0]!.score).toBe(99)
    expect(details[1]!.score).toBe(-1)

    const none = wordScoreDetailsOf('Hello world', null, null)
    expect(none.map((d) => d.score)).toEqual([-1, -1])
    expect(none.every((d) => d.sylls.length === 0 && d.phones.length === 0)).toBe(true)
  })

  it('空明细：只有词，分数 -1', () => {
    expect(emptyWordScoreDetail('hello')).toMatchObject({
      word: 'hello',
      ipa: '',
      stress: '',
      score: -1,
      dp: '',
      badPhones: [],
      sylls: [],
      phones: [],
    })
  })
})

describe('wordScoreViewOf —— 抽屉展示视图', () => {
  it('⭐ 分数 / 分值色 / 错法 / 音节读错 / 讯飞音素', () => {
    const d = wordScoreDetailsOf(
      'Hello',
      [
        score({
          word: 'hello',
          score: 95.4,
          dp: 'normal',
          sylls: [
            { text: 'he', score: 99.6, accent: 0, err: 0 },
            { text: 'llo', score: 41.2, accent: 0, err: 1 },
          ],
          phones: [
            { text: 'h', gwpp: -1.2, dp: 0 },
            { text: 'ow', gwpp: -5.5, dp: 0 },
          ],
        }),
      ],
      [meta('/həˈloʊ/', 1)],
    )[0]
    const v = wordScoreViewOf(d)
    expect(v.scoreText).toBe('95')
    expect(v.scoreClass).toBe('text-score-high')
    expect(v.dpLabel).toBe('发音正常')
    expect(v.stress).toBe('重读')
    expect(v.sylls).toEqual([
      { text: 'he', scoreText: '100', bad: false },
      { text: 'llo', scoreText: '41', bad: true },
    ])
    expect(v.phoneMode).toBe('xfyun')
    expect(v.phones[0]).toMatchObject({ text: 'h', bad: false, gwppText: '-1.2' })
    expect(v.phones[1]).toMatchObject({ text: 'ow', bad: true, gwppText: '-5.5' })
  })

  it('⭐ 有道音素：judge → ✓ / ✗，calibration → 读成了什么', () => {
    const d = wordScoreDetailsOf(
      'Hello',
      [
        score({
          word: 'hello',
          score: 70,
          phones: [
            { text: 'h', score: 80, judge: true, dp: 0 },
            { text: 'ow', score: 50, judge: false, calibration: 'ɜ', dp: 0 },
          ],
        }),
      ],
      [],
    )[0]
    const v = wordScoreViewOf(d)
    expect(v.phoneMode).toBe('youdao')
    expect(v.phones[0]).toMatchObject({ bad: false, judgeText: '✓', scoreText: '80' })
    expect(v.phones[1]).toMatchObject({ bad: true, judgeText: '✗', scoreText: '50' })
    expect(v.phones[1]!.detailText).toContain('读成 /ɜ/')
  })

  it('⭐ 没有评分：显示「—」、不套分值色，说明没有这一词的评分', () => {
    const v = wordScoreViewOf(emptyWordScoreDetail('hello'))
    expect(v.scoreText).toBe('—')
    expect(v.scoreClass).toBe('')
    expect(v.dpLabel).toBe('没有这一词的评分')
    expect(v.badPhones).toEqual([])
  })

  it('错法代号 → 中文文案', () => {
    expect(dpLabelOf('normal')).toBe('发音正常')
    expect(dpLabelOf('omission')).toBe('漏读')
    expect(dpLabelOf('insertion')).toBe('多读')
    expect(dpLabelOf('repetition')).toBe('重复读')
    expect(dpLabelOf('mispronunciation')).toBe('发音不准')
    expect(dpLabelOf('')).toBe('')
    expect(dpLabelOf('weird-code')).toBe('weird-code')
  })
})
