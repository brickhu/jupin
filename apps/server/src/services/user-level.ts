/**
 * ⭐ **用户能力等级（A1–C2）** —— 播放列表"难度匹配"的唯一输入。
 *
 * ## 怎么算（用户 2026-12-05 定：由真实成绩推，不让用户选）
 *
 * 对每一档难度 d，看这个用户在该档句子上的**平均分**，
 * 取"平均分最接近 82"的那一档 —— 82 是"读得下来、但还得练"的位置。
 *
 *   · 平均 90+ ⇒ 这一档太简单，实际会落到更高一档（因为高难度档的平均分更接近 82）
 *   · 平均 70- ⇒ 太吃力，落到更低一档
 *   · 样本 < 5 条 ⇒ 给 2（A2）起步，不猜
 *
 * ⚠️ 用 `participations.best_score`（一档一句一行，不重复计数），不用 submissions：
 *    同一个句子反复刷会把平均分拉向"熟练"，而被反复刷的往往是**已经会**的那句。
 * ⚠️ 只在提交结算后调一次（增量），不做定时任务。
 */
import { and, eq } from 'drizzle-orm'

import { db, type Executor } from '../db'
import { articles, participations, users } from '../db/schema'
import { confirmedParticipation } from './participation-filter'

/** 目标平均分：难度"刚好合适"的位置 */
const TARGET_SCORE = 82
/** 少于这么多句有成绩就不改等级 */
const MIN_SAMPLES = 5
/** 新用户的起步档：A2 */
export const DEFAULT_LEVEL = 2
/** 等级范围 1..6（A1..C2） */
const MIN_LEVEL = 1
const MAX_LEVEL = 6

export interface LevelSample {
  difficulty: number
  score: number
}

/**
 * 纯函数：从 (难度, 成绩) 样本推出等级。**可单测**，不碰数据库。
 */
export function levelFromSamples(samples: LevelSample[]): number {
  const valid = samples.filter((s) => Number.isFinite(s.score) && s.score >= 0 && s.difficulty >= MIN_LEVEL)
  if (valid.length < MIN_SAMPLES) return DEFAULT_LEVEL

  const byDifficulty = new Map<number, number[]>()
  for (const s of valid) {
    const d = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(s.difficulty)))
    const arr = byDifficulty.get(d)
    if (arr) arr.push(s.score)
    else byDifficulty.set(d, [s.score])
  }

  let best = DEFAULT_LEVEL
  let bestGap = Number.POSITIVE_INFINITY
  for (const [d, scores] of byDifficulty) {
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length
    const gap = Math.abs(avg - TARGET_SCORE)
    /** ⚠️ 平手时取**高**的那一档：宁可略难一点，也别把人练困** */
    if (gap < bestGap || (gap === bestGap && d > best)) {
      bestGap = gap
      best = d
    }
  }
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, best))
}

/**
 * 重算并写回 `users.level`。返回新等级。
 * ⚠️ 确认流程会传入同一个事务；数据库错误必须抛出让整笔确认回滚，
 *    不能只更新一半再吞掉异常。
 */
export async function refreshUserLevel(
  userId: number,
  database: Executor = db,
): Promise<number | null> {
  if (!Number.isFinite(userId) || userId <= 0) return null
  const rows = await database
    .select({ score: participations.bestScore, difficulty: articles.difficulty })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    /** ⚠️ 待确认的参与行 best 仍是初始 0，不能拿来算等级（只认已确认的参与） */
    .where(and(eq(participations.userId, userId), confirmedParticipation))
  /** ⚠️ `best_score` 是 decimal（驱动给字符串）；-1 = 还没成绩，纯函数里会滤掉 */
  const level = levelFromSamples(
    rows.map((r) => ({ difficulty: Number(r.difficulty), score: Number(r.score) })),
  )
  await database.update(users).set({ level }).where(eq(users.id, userId))
  return level
}
