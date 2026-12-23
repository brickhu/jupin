import { describe, expect, it } from 'vitest'
import {
  POINTS_PER_CORRECT_WORD,
  POINT_DIFFICULTY_FACTORS,
  pointDifficultyFactorOf,
  readingPointsOf,
  vocabReviewPointsOf,
} from './points'

describe('积分 · 朗读确认（prd §7.6a）', () => {
  it('⭐ round(得分 × 难度系数)：A2 80 分 → 0.5 → 40', () => {
    expect(readingPointsOf({ score: 80, difficulty: 'A2' })).toEqual({ earned: 40, factor: 0.5 })
  })

  it('⭐ 每一次确认都给：同样的分不因新句 / 重读 / 破前高而不同（没有前高参数）', () => {
    expect(readingPointsOf({ score: 66.6, difficulty: 'B1' })).toEqual({ earned: 47, factor: 0.7 })
    expect(readingPointsOf({ score: 60, difficulty: 'A1' }).earned).toBe(18)
    expect(readingPointsOf({ score: 60, difficulty: 'C2' }).earned).toBe(78)
  })

  it('⭐ 0 分 = 0 积分、无保底；负分 / 脏值也按 0 处理', () => {
    expect(readingPointsOf({ score: 0, difficulty: 'C2' }).earned).toBe(0)
    expect(readingPointsOf({ score: -5, difficulty: 'A1' }).earned).toBe(0)
    expect(readingPointsOf({ score: Number.NaN, difficulty: 'B2' }).earned).toBe(0)
  })

  it('难度未知（老内容 / null）按 A1 兜底，不报错也不给 0', () => {
    expect(pointDifficultyFactorOf(null)).toBe(POINT_DIFFICULTY_FACTORS[0])
    expect(readingPointsOf({ score: 100, difficulty: null }).earned).toBe(30)
  })

  it('难度系数随档位单调递增，且 A2 为 0.5 量级（暂定值，待测算）', () => {
    for (let i = 1; i < POINT_DIFFICULTY_FACTORS.length; i++) {
      expect(POINT_DIFFICULTY_FACTORS[i]).toBeGreaterThan(POINT_DIFFICULTY_FACTORS[i - 1] as number)
    }
    expect(pointDifficultyFactorOf('A2')).toBe(0.5)
  })
})

describe('积分 · 背单词复习（prd §7.12）', () => {
  it('⭐ 每个答对的词 2 分、答错 0：10 词对 7 → 14 分', () => {
    expect(POINTS_PER_CORRECT_WORD).toBe(2)
    expect(vocabReviewPointsOf({ correctWords: 7 })).toBe(14)
  })

  it('⭐ 不按正确率打折、不设上限：1 词对 1 → 2 分；100 词全对 → 200 分', () => {
    expect(vocabReviewPointsOf({ correctWords: 1 })).toBe(2)
    expect(vocabReviewPointsOf({ correctWords: 100 })).toBe(200)
    expect(vocabReviewPointsOf({ correctWords: 0 })).toBe(0)
    expect(vocabReviewPointsOf({ correctWords: -3 })).toBe(0)
  })
})
