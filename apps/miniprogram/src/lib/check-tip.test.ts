import { describe, expect, it } from 'vitest'
import { beatenPercentOf, checkTipOf, praiseOf } from './check-tip'

/**
 * ⚠️ 这行字的每一段都是**判据**（用户 2026-12-11 定的稿）：
 *    百分比怎么算、什么分算"还有改善空间"、没有弱词时说什么。
 *    写错不会报错，只会让用户读到一句不成立的话。
 */

describe('beatenPercentOf —— 打败百分比', () => {
  it('第 1 名 / 5 人 ⇒ 80%（稿里的数）', () => {
    expect(beatenPercentOf(1, 5)).toBe(80)
  })

  it('向下取整（2/3 ⇒ 33%）', () => {
    expect(beatenPercentOf(2, 3)).toBe(33)
  })

  it('⭐ 名次 / 人数不可信 ⇒ null（不写 0%）', () => {
    expect(beatenPercentOf(0, 5)).toBeNull()
    expect(beatenPercentOf(1, 0)).toBeNull()
    expect(beatenPercentOf(6, 5)).toBeNull()
    expect(beatenPercentOf(null, 5)).toBeNull()
  })
})

describe('praiseOf —— 表扬档', () => {
  it('≥80 非常棒 / 40–80 不错 / <40 继续加油', () => {
    expect(praiseOf(80)).toBe('非常棒')
    expect(praiseOf(79)).toBe('不错')
    expect(praiseOf(40)).toBe('不错')
    expect(praiseOf(39)).toBe('继续加油')
  })

  it('不知道百分比 ⇒ 只说「很棒」（不编一个数）', () => {
    expect(praiseOf(null)).toBe('很棒')
  })
})

describe('checkTipOf —— confirm 的 👍 点评行', () => {
  const words = [
    { word: 'Always', score: 95 },
    { word: 'that', score: 55 },
    { word: 'you', score: 30 },
    { word: 'else.', score: 50 },
  ]

  it('⭐ 稿里的整句（that,you 是低于 60 的前两个词，按句子顺序）', () => {
    expect(checkTipOf({ rank: 1, participantCount: 5, words })).toBe(
      '非常棒，你已经打败80%的读友啦，that,you 等单词的发音还有改善空间，点击单词可查看详情。',
    )
  })

  it('点名最多 2 个词；标点去掉', () => {
    expect(checkTipOf({ rank: 1, participantCount: 5, words })).not.toContain('else')
  })

  it('⭐ 没有低于 60 的词 ⇒ 说"每个词都读得很稳"，不硬说还有改善空间', () => {
    const all = words.map((w) => ({ ...w, score: 90 }))
    expect(checkTipOf({ rank: 1, participantCount: 5, words: all })).toBe(
      '非常棒，你已经打败80%的读友啦，这一句的每个词都读得很稳，点击单词可查看详情。',
    )
  })

  it('拿不到名次 / 人数 ⇒ 不提百分比', () => {
    expect(checkTipOf({ rank: null, participantCount: null, words })).toBe(
      '很棒，that,you 等单词的发音还有改善空间，点击单词可查看详情。',
    )
  })

  it('⚠️ 没有逐词结果 ⇒ 整行空串（"点击单词"点了没东西就不说）', () => {
    expect(checkTipOf({ rank: 1, participantCount: 5, words: [] })).toBe('')
    expect(checkTipOf({ rank: 1, participantCount: 5, words: null })).toBe('')
  })
})
