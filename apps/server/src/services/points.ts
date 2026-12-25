import { and, desc, eq, lt, sql } from 'drizzle-orm'
import type { ArticleLevel, PointsResponse } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles, pointLedger, submissions } from '../db/schema'

/**
 * ⭐⭐ **积分记账**（prd §7.6a）—— 全站唯一写 `point_ledger` 的地方。
 *
 * ⚠️ 积分是**只增不减的参与累积**（用户 2026-12-23 定）：只有入账，没有出账；
 *    没有「余额缓存列」—— 总数直接从账本 `SUM(delta)` 汇总，不存第二份真相。
 *
 * ⚠️ 谁调用：
 *    · 朗读：`services/settle.ts` 在确认后的结算事务里，按 `submissions.points_earned` 入账；
 *    · 背单词：`services/vocab.ts` 的整场复习结算里，按答对词数入账。
 *    两处都靠 `(reason, ref_type, ref_id, user_id)` 唯一键保证「一次只记一次」。
 */

export const POINT_REASON = {
  /** 朗读确认（refType='submission', refId=submissionId） */
  reading: 'read_confirm',
  /** 生词复习整场结算（refType='vocab_session', refId=sessionId） */
  vocab: 'vocab_review',
} as const

export interface GrantPointsInput {
  userId: number
  /** 只收正数（积分只能涨）；<= 0 时什么都不写 */
  delta: number
  reason: string
  refType: string
  refId: string
}

export interface GrantPointsResult {
  /** 这一次调用是否真的新记了一笔（false = 之前已经记过 / delta<=0） */
  granted: boolean
  /** 这一 (reason, refType, refId, user) 对应账本上的最终金额（重复调用回放同一个数） */
  delta: number
}

/**
 * ⭐ **入账一笔积分**（幂等）。⚠️ 必须在调用方的事务里跑。
 *
 * ⚠️ 先查重再插入：同一把提交 / 同一场复习重复调结算时，回放上一次的金额，不重复加。
 * ⚠️ 并发下若两边都查到"没有"：唯一索引会挡住第二条（`onDuplicateKeyUpdate` 自赋值
 *    让它安静地失败），然后重新读一遍账本 —— 返回的仍是那一笔唯一记录的金额。
 */
export async function grantPoints(tx: Executor, input: GrantPointsInput): Promise<GrantPointsResult> {
  const delta = Math.floor(Number(input.delta) || 0)
  const where = and(
    eq(pointLedger.reason, input.reason),
    eq(pointLedger.refType, input.refType),
    eq(pointLedger.refId, input.refId),
    eq(pointLedger.userId, input.userId),
  )

  const [dup] = await tx.select({ delta: pointLedger.delta }).from(pointLedger).where(where).limit(1)
  if (dup) return { granted: false, delta: Number(dup.delta ?? 0) }
  if (delta <= 0) return { granted: false, delta: 0 }

  await tx
    .insert(pointLedger)
    .values({
      userId: input.userId,
      delta,
      reason: input.reason,
      refType: input.refType,
      refId: input.refId,
    })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } })

  const [row] = await tx.select({ delta: pointLedger.delta }).from(pointLedger).where(where).limit(1)
  const stored = Number(row?.delta ?? 0)
  return { granted: stored === delta, delta: stored }
}

/** ⭐ 当前积分总数（只增不减）—— 从账本汇总，不存缓存列 */
export async function readPoints(userId: number, tx: Executor = db): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number | null>`COALESCE(SUM(${pointLedger.delta}), 0)` })
    .from(pointLedger)
    .where(eq(pointLedger.userId, userId))
  return Number(row?.total ?? 0)
}

/**
 * ⭐ **积分流水**（`GET /api/user/points`，prd §7.6a）—— 当前总数 + 倒序流水（游标分页）。
 *
 * ⚠️ 朗读积分 LEFT JOIN 回 `submissions` / `articles`，带出难度与**成就发生时刻**
 *    （补跑结算时 ledger.created_at 会晚很多，时间应显示 submissions.created_at）；
 *    背单词积分没有 submission，退回入账时刻。
 * ⚠️ LEFT JOIN 不是 INNER：任何一种新 reason（或对不上行的历史数据）都不该从流水里消失。
 */
export async function readPointLedger(
  userId: number,
  limit: number,
  before: number | null,
  tx: Executor = db,
): Promise<PointsResponse> {
  const rows = await tx
    .select({
      id: pointLedger.id,
      delta: pointLedger.delta,
      reason: pointLedger.reason,
      refType: pointLedger.refType,
      refId: pointLedger.refId,
      createdAt: pointLedger.createdAt,
      achievedAt: submissions.createdAt,
      difficulty: articles.difficulty,
    })
    .from(pointLedger)
    .leftJoin(
      submissions,
      and(eq(pointLedger.refType, 'submission'), eq(submissions.id, pointLedger.refId)),
    )
    .leftJoin(articles, eq(articles.id, submissions.articleId))
    .where(
      before === null
        ? eq(pointLedger.userId, userId)
        : and(eq(pointLedger.userId, userId), lt(pointLedger.id, before)),
    )
    .orderBy(desc(pointLedger.id))
    .limit(limit)

  return {
    points: await readPoints(userId, tx),
    items: rows.map((r) => ({
      id: r.id,
      delta: r.delta,
      reason: r.reason,
      refType: r.refType,
      refId: r.refId,
      createdAt: r.createdAt.toISOString(),
      ...(r.refType === 'submission' && r.achievedAt ? { achievedAt: r.achievedAt.toISOString() } : {}),
      ...(r.difficulty ? { difficulty: r.difficulty as ArticleLevel } : {}),
    })),
    nextBefore: rows.length === limit ? (rows[rows.length - 1]?.id ?? null) : null,
  }
}
