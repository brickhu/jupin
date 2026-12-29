/**
 * ⭐ **刷到 / 读过** —— 播放列表个性化的数据来源。
 *
 * 一张表两件事：
 *   · **曝光**（只有 articleId）：`impressions++`、`last_seen_at = now` —— 新内容扶持看它；
 *   · **读完**（带 score）：`read_count++`、`last_score/best_score`、**重算复习间隔**。
 *
 * ## 复习间隔（艾宾浩斯的极简版）
 *
 *   ≥ 85 → `interval × 2`（≥ 90 再乘 1.25）
 *   60–85 → 不变
 *   < 60 → **重置 1 天**（当没记住）
 *
 * 然后 `due_at = now + interval 天`。到期越久，播放列表里"复习"那一档的权重越高。
 *
 * ⚠️ 为什么不在提交链路里顺带记：提交是**服务端自己知道**的，但"刷到"只有客户端知道；
 *    两者走同一个接口（带/不带 score）才能保证口径一致。
 * ⚠️ 上限：`intervalDays` 封顶 120 天 —— 不封顶的话老句子会永远不再出现。
 * ⚠️ **首次读完**（`readCount` 0→1 的那次带分上报）会给读者当时的每个粉丝发一条站内通知
 *    （prd §7.13 `read`，文案 / 去向 / 去重配置在 shared 的通知目录）。只在这一次发：
 *    后面重读不再发，后来才关注的人也收不到旧句子的动态。
 *    曝光（不带 score）不算读完；整个记录 + 通知在同一个事务里。
 */
import { and, eq, sql } from 'drizzle-orm'

import { db } from '../db'
import { articleViews, users } from '../db/schema'
import { dispatchNotification, followerIdsOf } from './notifications'

/** 一次上报里的一条 */
export interface ViewRecord {
  articleId: string
  /** 有成绩 = 读完了；没有 = 只是刷到 */
  score?: number | null
}

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_INTERVAL_DAYS = 120

/**
 * 纯函数：根据**上一次**的间隔和**这一次**的成绩，算出新间隔（天）。
 */
export function nextIntervalDays(prevDays: number, score: number): number {
  const prev = Math.max(1, Math.round(prevDays) || 1)
  let next: number
  if (score >= 90) next = Math.ceil(prev * 2.5)
  else if (score >= 85) next = prev * 2
  else if (score >= 60) next = prev
  else next = 1
  return Math.min(MAX_INTERVAL_DAYS, Math.max(1, next))
}

/**
 * 批量记录：曝光 / 读完。
 * ⚠️ 它不是幂等接口：同一条重复上报会再计一次曝光 / 阅读；但同批重复的 articleId 按顺序
 *    全部生效，不会把已有的曝光 / 阅读 / 最好成绩重置或漏掉。
 * ⚠️ 使用用户行锁串行 + SQL 增量；首次读完通知与统计在一个事务里。
 */
export async function recordArticleViews(userId: number, items: ViewRecord[]): Promise<number> {
  if (!Number.isFinite(userId) || userId <= 0) return 0
  if (!Array.isArray(items) || items.length === 0) return 0
  if (!items.some((x) => String(x?.articleId ?? '').trim())) return 0
  const now = new Date()

  return db.transaction(async (tx) => {
    /**
     * ⭐ 用户行锁：同一用户的曝光 / 读完上报串行，且与 `recordArticleEvents` 共用同一把锁；
     *    这样读取旧 `readCount/intervalDays` 后不会有人插进来改同一行。
     */
    const [locked] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
      .limit(1)
    if (!locked) return 0

    /** 这一批里「首次读完」的句子 —— 等所有写入完成后统一发通知（同一个事务） */
    const firstReads = new Set<string>()
    let written = 0
    for (const raw of items) {
      const articleId = String(raw?.articleId ?? '').trim()
      if (!articleId) continue
      const score =
        typeof raw.score === 'number' && Number.isFinite(raw.score) ? Math.round(raw.score) : null

      const [prev] = await tx
        .select({
          readCount: articleViews.readCount,
          intervalDays: articleViews.intervalDays,
        })
        .from(articleViews)
        .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, articleId)))
        .for('update')
        .limit(1)

      if (!prev) {
        const intervalDays = score === null ? 1 : nextIntervalDays(1, score)
        await tx.insert(articleViews).values({
          userId,
          articleId,
          firstSeenAt: now,
          lastSeenAt: now,
          impressions: 1,
          readCount: score === null ? 0 : 1,
          lastScore: score ?? -1,
          bestScore: score ?? -1,
          intervalDays,
          dueAt: new Date(now.getTime() + intervalDays * DAY_MS),
        })
        if (score !== null) firstReads.add(articleId)
        written++
        continue
      }

      /**
       * ⭐ 计数器与最好成绩用 SQL 增量，不做“读出 impressions 再写回绝对值”；
       *    intervalDays 依赖上一间隔和本次分数，只能由已锁住的旧值在 JS 里算。
       */
      if (score === null) {
        await tx
          .update(articleViews)
          .set({
            lastSeenAt: now,
            impressions: sql`${articleViews.impressions} + 1`,
          })
          .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, articleId)))
      } else {
        const intervalDays = nextIntervalDays(prev.intervalDays, score)
        await tx
          .update(articleViews)
          .set({
            lastSeenAt: now,
            impressions: sql`${articleViews.impressions} + 1`,
            readCount: sql`${articleViews.readCount} + 1`,
            lastScore: score,
            bestScore: sql`GREATEST(${articleViews.bestScore}, ${score})`,
            intervalDays,
            dueAt: new Date(now.getTime() + intervalDays * DAY_MS),
          })
          .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, articleId)))
        /** 之前只是刷到过（readCount 0）⇒ 这一次是第一次读完 */
        if (prev.readCount === 0) firstReads.add(articleId)
      }
      written++
    }

    /** ⭐ 首次读完 → 通知读者**此刻**的每个粉丝（批内同句只发一次；通知表唯一键再兜底） */
    if (firstReads.size > 0) {
      const followerIds = await followerIdsOf(userId, tx)
      for (const articleId of firstReads) {
        await dispatchNotification({
          kind: 'read',
          actorId: userId,
          recipientIds: followerIds,
          articleId,
          tx,
        })
      }
    }
    return written
  })
}
