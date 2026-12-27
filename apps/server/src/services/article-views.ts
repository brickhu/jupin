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
import { and, eq, inArray } from 'drizzle-orm'

import { db } from '../db'
import { articleViews } from '../db/schema'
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
 * 批量记录：曝光 / 读完。**幂等友好**：同一条重复上报只会多加一次曝光。
 */
export async function recordArticleViews(userId: number, items: ViewRecord[]): Promise<number> {
  if (!Number.isFinite(userId) || userId <= 0) return 0
  const now = new Date()
  const ids = Array.from(new Set(items.map((x) => String(x.articleId ?? '').trim()).filter(Boolean)))
  if (ids.length === 0) return 0

  return db.transaction(async (tx) => {
    /** 先读出现有行，才能在 JS 里算间隔（MySQL 没有方便的 upsert + 表达式组合） */
    const existing = await tx
      .select()
      .from(articleViews)
      .where(and(eq(articleViews.userId, userId), inArray(articleViews.articleId, ids)))
    const byId = new Map(existing.map((r) => [r.articleId, r]))

    /** 这一批里「首次读完」的句子 —— 等所有写入完成后统一发通知（同一个事务） */
    const firstReads: string[] = []
    let written = 0
    for (const raw of items) {
      const articleId = String(raw.articleId ?? '').trim()
      if (!articleId) continue
      const prev = byId.get(articleId)
      const score = typeof raw.score === 'number' && Number.isFinite(raw.score) ? Math.round(raw.score) : null

      if (!prev) {
        const intervalDays = score === null ? 1 : nextIntervalDays(1, score)
        await tx
          .insert(articleViews)
          .values({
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
          .onDuplicateKeyUpdate({ set: { lastSeenAt: now, impressions: 1 } })
        if (score !== null) firstReads.push(articleId)
        written++
        continue
      }

      if (score === null) {
        await tx
          .update(articleViews)
          .set({ lastSeenAt: now, impressions: prev.impressions + 1 })
          .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, articleId)))
      } else {
        const intervalDays = nextIntervalDays(prev.intervalDays, score)
        await tx
          .update(articleViews)
          .set({
            lastSeenAt: now,
            impressions: prev.impressions + 1,
            readCount: prev.readCount + 1,
            lastScore: score,
            bestScore: Math.max(prev.bestScore, score),
            intervalDays,
            dueAt: new Date(now.getTime() + intervalDays * DAY_MS),
          })
          .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, articleId)))
        /** 之前只是刷到过（readCount 0）⇒ 这一次是第一次读完 */
        if (prev.readCount === 0) firstReads.push(articleId)
      }
      written++
    }

    /** ⭐ 首次读完 → 通知读者**此刻**的每个粉丝（批量 + 幂等；没有粉丝就什么都不写） */
    if (firstReads.length > 0) {
      const followerIds = await followerIdsOf(userId, tx)
      for (const articleId of new Set(firstReads)) {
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
