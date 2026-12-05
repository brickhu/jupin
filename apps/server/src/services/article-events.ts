/**
 * ⭐⭐ **行为事件** —— 「听了没 / 听完了没 / 停了多久」的唯一写入方（用户 2026-12-05 定）。
 *
 * ## 两套统计，别混
 *
 * | 指标 | 口径 | 存哪 |
 * |---|---|---|
 * | **播放量** | **点一次播放 = +1**，**不去重**（连播两遍算两次，同抖音/Spotify） | `articles.play_count`（冗余计数）+ 事件行 |
 * | **完播率** | `complete / play`（事件比） | 现算（`playStatsOf`） |
 * | 我在这句上的行为 | 听了几次 / 累计播放毫秒 / 累计停留毫秒 | `article_views` 的聚合列 |
 *
 * ⚠️ **播放量 ≠ 刷到**：`article_views.impressions` 是"这一屏出现在眼前"，
 *    本文件只管"真的出声了"。把两者混在一起，"最热门的句子"会变成"被滑过最多的句子"。
 * ⚠️ 计数是冗余值（真相在 `article_events`）：只为了让播放列表的"热度"能在 SQL 里排序。
 */
import { and, eq, inArray, sql } from 'drizzle-orm'

import { db } from '../db'
import { articleEvents, articleViews, articles } from '../db/schema'

export type EventKind = 'play' | 'complete' | 'pause' | 'skip'

const KINDS: readonly EventKind[] = ['play', 'complete', 'pause', 'skip']

export interface EventRecord {
  articleId: string
  kind: EventKind
  /** 这一段行为的时长（毫秒）；play/complete 可以不带 */
  ms?: number
}

/** 单次上报最多几条（防止一次刷一屏就发几百条） */
const MAX_BATCH = 40

export function isEventKind(v: unknown): v is EventKind {
  return typeof v === 'string' && (KINDS as readonly string[]).includes(v)
}

/**
 * 纯函数：完播率。
 * ⚠️ 分母为 0 时给 `null`（"还没有人播过"≠"完播率 0%"）。
 */
export function completionRate(playCount: number, completeCount: number): number | null {
  if (!Number.isFinite(playCount) || playCount <= 0) return null
  const c = Math.max(0, Math.min(playCount, Number(completeCount) || 0))
  return Math.round((c / playCount) * 1000) / 1000
}

/**
 * 批量写入事件 + 更新两处聚合。
 *
 * ⚠️ 匿名（userId <= 0）**什么都不写**：没有"这个人"，就没有行为可言。
 * ⚠️ 逐条异步写会很慢，所以按 kind 分组批量处理（一次上报通常 1–10 条）。
 */
export async function recordArticleEvents(userId: number, items: EventRecord[]): Promise<number> {
  if (!Number.isFinite(userId) || userId <= 0) return 0
  const clean = items
    .filter((it) => it && typeof it.articleId === 'string' && it.articleId.trim() && isEventKind(it.kind))
    .slice(0, MAX_BATCH)
  if (clean.length === 0) return 0

  const now = new Date()
  await db.insert(articleEvents).values(
    clean.map((it) => ({
      userId,
      articleId: it.articleId.trim(),
      kind: it.kind,
      at: now,
      metaMs: Math.max(0, Math.round(Number(it.ms) || 0)),
    })),
  )

  /** 聚合：先保证 `article_views` 有行（首次播放时可能连"刷到"都没记过） */
  const byArticle = new Map<string, { play: number; complete: number; playMs: number; dwellMs: number }>()
  for (const it of clean) {
    const id = it.articleId.trim()
    const cur = byArticle.get(id) ?? { play: 0, complete: 0, playMs: 0, dwellMs: 0 }
    if (it.kind === 'play') cur.play++
    else if (it.kind === 'complete') cur.complete++
    else if (it.kind === 'pause') cur.playMs += Math.max(0, Math.round(Number(it.ms) || 0))
    else if (it.kind === 'skip') cur.dwellMs += Math.max(0, Math.round(Number(it.ms) || 0))
    byArticle.set(id, cur)
  }

  const ids = Array.from(byArticle.keys())
  const existing = await db
    .select({ articleId: articleViews.articleId })
    .from(articleViews)
    .where(and(eq(articleViews.userId, userId), inArray(articleViews.articleId, ids)))
  const has = new Set(existing.map((r) => r.articleId))

  for (const id of ids) {
    if (!has.has(id)) {
      await db
        .insert(articleViews)
        .values({
          userId,
          articleId: id,
          firstSeenAt: now,
          lastSeenAt: now,
          impressions: 1,
        })
        .onDuplicateKeyUpdate({ set: { lastSeenAt: now } })
    }
    const a = byArticle.get(id)!
    const patch: Record<string, unknown> = {}
    if (a.play > 0) {
      patch.playCount = sql`${articleViews.playCount} + ${a.play}`
      patch.lastPlayAt = now
    }
    if (a.playMs > 0) patch.playMs = sql`${articleViews.playMs} + ${a.playMs}`
    if (a.dwellMs > 0) patch.dwellMs = sql`${articleViews.dwellMs} + ${a.dwellMs}`
    if (Object.keys(patch).length > 0) {
      await db
        .update(articleViews)
        .set(patch)
        .where(and(eq(articleViews.userId, userId), eq(articleViews.articleId, id)))
    }
    /** ⭐ 播放量（全站、不去重）—— 只有 `play` 才加 */
    if (a.play > 0) {
      await db
        .update(articles)
        .set({ playCount: sql`${articles.playCount} + ${a.play}` })
        .where(eq(articles.id, id))
    }
  }
  return clean.length
}

export interface PlayStats {
  /** 播放量（不去重） */
  playCount: number
  /** 播完次数 */
  completeCount: number
  /** 完播率（0..1）；没播过 = null */
  rate: number | null
}

/**
 * 按句子算播放统计（完播率用）。
 * ⚠️ 现在没有调用方（播放量暂不展示，用户 2026-12-05 定），但**口径要留在代码里** ——
 *    展示那一层接上来时不该再发明第二套算法。
 */
export async function playStatsOf(articleIds: string[]): Promise<Map<string, PlayStats>> {
  const out = new Map<string, PlayStats>()
  const ids = Array.from(new Set(articleIds.filter(Boolean)))
  if (ids.length === 0) return out
  const rows = await db
    .select({
      articleId: articleEvents.articleId,
      kind: articleEvents.kind,
      n: sql<number>`COUNT(*)`,
    })
    .from(articleEvents)
    .where(inArray(articleEvents.articleId, ids))
    .groupBy(articleEvents.articleId, articleEvents.kind)
  for (const id of ids) out.set(id, { playCount: 0, completeCount: 0, rate: null })
  for (const r of rows) {
    const cur = out.get(r.articleId)!
    const n = Number(r.n) || 0
    if (r.kind === 'play') cur.playCount = n
    else if (r.kind === 'complete') cur.completeCount = n
  }
  for (const st of out.values()) st.rate = completionRate(st.playCount, st.completeCount)
  return out
}
