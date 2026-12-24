import { rankOf } from './level'
import type { ArticleLevel } from './types/content'

/**
 * ⭐ 积分 —— **只增不减的参与累积**（规格：prd §7.6a）。
 *
 * ⚠️⚠️ 它不是货币：不能花、不能扣、不能兑换，只记「我参与了多少」。
 *    所以这里没有余额 / 出账 / 兑换之类的概念，只有「这一把得多少积分」。
 *
 * ⚠️ 难度系数是**独立的一张表**（按 CEFR 六档）：跟发积分还是发饼干没有本质关系。
 *    数值待单独测算（用户 2026-12-23：先按 A2 ≈ 0.5 的量级暂定，后面统一重标定）。
 *    改它 = 改 prd §7.6a 与这里，别在路由 / 端侧另写一份。
 */

/** 难度系数，按 `ArticleLevel` 下标取：A1 … C2（暂定值，待测算） */
export const POINT_DIFFICULTY_FACTORS: readonly number[] = [0.3, 0.5, 0.7, 0.9, 1.1, 1.3]

/** ⭐ 背单词：每个**答对**的词多少积分（答错 0；不设上限，prd §7.12） */
export const POINTS_PER_CORRECT_WORD = 2

/** 难度 → 积分系数；难度未知（老内容 / null）按 A1 兜底，不报错也不给 0 */
export function pointDifficultyFactorOf(level: ArticleLevel | null | undefined): number {
  const rank = rankOf(level)
  return rank === null ? (POINT_DIFFICULTY_FACTORS[0] as number) : (POINT_DIFFICULTY_FACTORS[rank] ?? (POINT_DIFFICULTY_FACTORS[0] as number))
}

export interface ReadingPointsAward {
  /** 这一把确认后得到的积分（0 = 0 分 / 算不出来） */
  earned: number
  /** 这一句的难度系数（快照里要能回答"为什么是这个数"） */
  factor: number
}

/**
 * ⭐ **一次朗读确认得多少积分**（用户 2026-12-23 定）：
 *   `round(得分 × 难度系数)` —— 每一次确认的提测都给，不分新句 / 重读 / 是否破前高。
 *
 * ⚠️ **不带单词数**（用户 2026-12-23 定）：积分度量表现，不度量句子长短。
 * ⚠️ **0 分 = 0 积分、无保底**（用户 2026-12-23 定）：乘法公式天然处理低分与 0 分，
 *    加保底会让静音 / 无效的提测也白拿积分。
 */
export function readingPointsOf(input: {
  score: number
  difficulty: ArticleLevel | null | undefined
}): ReadingPointsAward {
  const factor = pointDifficultyFactorOf(input.difficulty)
  const score = Math.max(0, Number(input.score) || 0)
  if (!Number.isFinite(score) || score <= 0) return { earned: 0, factor }
  return { earned: Math.round(score * factor), factor }
}

/**
 * ⭐ **一场复习得多少积分**（用户 2026-12-23 定）：
 *   每个答对的词 `POINTS_PER_CORRECT_WORD`（2）分，答错 0；按词数算，不按正确率，不设上限。
 *   —— 愿意加 100 个词进来复习正是鼓励的行为，多答对多拿。
 */
export function vocabReviewPointsOf(input: { correctWords: number }): number {
  const correct = Math.max(0, Math.floor(Number(input.correctWords) || 0))
  return correct * POINTS_PER_CORRECT_WORD
}
