import { rankOf } from './level'
import type { ArticleLevel } from './types/content'

/**
 * ⭐ 句子难度系数（用户 2026-12-30 定）：
 *    A1 0.55 / A2 0.6 / B1 0.75 / B2 0.8 / C1 0.95 / C2 1
 *    同一张表同时用于朗读积分与饼干基础发放。
 *    ⚠️ 难度缺失 / 认不出（包括旧 NULL 内容）按 A1=0.55 兜底，不跳过难度维度。
 */
export const DIFFICULTY_FACTORS: readonly number[] = [0.55, 0.6, 0.75, 0.8, 0.95, 1]

/** 难度系数缺失时的确定性兜底：最低档 A1。 */
export const DIFFICULTY_FACTOR_FALLBACK = DIFFICULTY_FACTORS[0] as number

/** CEFR 标签（兼容旧值）→ 难度系数；无法识别按 A1 兜底。 */
export function difficultyFactorOf(level: ArticleLevel | string | null | undefined): number {
  const rank = rankOf(level)
  return rank === null
    ? DIFFICULTY_FACTOR_FALLBACK
    : (DIFFICULTY_FACTORS[rank] ?? DIFFICULTY_FACTOR_FALLBACK)
}
