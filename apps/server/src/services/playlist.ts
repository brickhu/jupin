/**
 * ⭐⭐⭐ **播放列表** —— 「下一首听什么」的唯一实现（用户 2026-12-05 定）。
 *
 * ## 结构（照抄抖音/汽水的漏斗，只是每层换成规则）
 *
 *   召回（三路，各 ≤100）  →  粗排（一个 utility 分）  →  重排（配额 + 打散）  →  切页
 *   · 新内容池：按上线时间倒序（保证新句看得到）
 *   · 高热度池：按参与人数倒序（用户定的"热度"维度）
 *   · 复习池  ：`article_views.due_at <= now` 按到期程度倒序（艾宾浩斯）
 *
 * ## 快照（为什么不串页）
 *
 * `seed` 不变时结果必须**可复现**：候选池用 `publishedAt <= cutoff` 固定下来，
 * 排序里的随机项用 `hash(uid, articleId, seed)`（不是 Math.random）。
 * `cutoff` 存在 `cursor` 里 —— 服务端无状态，翻页不漂移。
 *
 * ## 配额（一批 10 条怎么拼）
 *
 *   5 新句 + 3 复习 + 2 探索（不够就从另一类补），然后"同标签最多连 2 句"打散。
 *   ⚠️ 配额只在**生成整条序列**时用；分页只是切这条序列，所以翻页不会重排。
 *
 * ## 分类
 *
 * 分类是**召回层的硬过滤**（不放宽、不混入别的分类），见 `tag` 参数。
 * 主标签（`tags[0]`）命中时给一点点软加权 —— 这是"分类因子"，不是过滤器。
 */
import { and, desc, eq, lte, sql } from 'drizzle-orm'

import { db } from '../db'
import { articleViews, articles, participations } from '../db/schema'
import type { ArticleCard, ArticleLevel, ArticleTheme } from '@jushuo/shared'
import {
  DEFAULT_LANG,
  normalizeLang,
  normalizeLevel,
  normalizeTags,
  rankOf,
  type LangTag,
  type ArticleAudioRecord,
} from '@jushuo/shared'

import { filterByTags } from './article-list'
import { hasContent } from './content'
import { getArenaStatsBatch } from './leaderboard'
import { loadArticleContent } from './content'
import { audioRefOf } from './standard-audio'
import { audiosOf, pickAudio } from './article-audio'

/** 每路召回的上限 */
const RECALL_LIMIT = 100
/** 一批多少条 */
export const PLAYLIST_BATCH = 10
/** 配额：新句 / 复习 / 探索 */
const QUOTA = { fresh: 5, review: 3, explore: 2 } as const
/** utility 权重（初值，别当定论） */
const W = { unread: 0.3, level: 0.2, fresh: 0.15, hot: 0.15, due: 0.1, random: 0.1 } as const
/** "最近刷过"的时间窗：30 天内算刷过（海量句库时不能永久排除） */
const SEEN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
/** 新鲜度衰减半衰期（天） */
const FRESH_HALF_LIFE_DAYS = 14

export interface PlaylistQuery {
  /** 0 = 匿名（无个性化） */
  userId: number
  /** 分类（等于 tags 的任一命中） */
  tag?: string
  seed: string
  /** 游标：`{o,c}` 的 base64；空 = 从第 0 条开始（c 取当前时间） */
  cursor?: string
  limit?: number
  /** 指定句：置顶且不移位 */
  lockId?: string
}

export interface PlaylistResult {
  items: ArticleCard[]
  seed: string
  /** 本批最后一条的位置（下次带上它） */
  cursor: string
  /** null = 这一类/这个分类已经到底 */
  nextCursor: string | null
  total: number
}

interface Candidate {
  articleId: string
  text: string
  tags: string[]
  difficulty: ArticleLevel
  publishedAt: Date | null
  createdAt: Date
  theme: ArticleTheme | null
  lang: LangTag
  audios: ArticleAudioRecord[] | null
  hot: number
  /** 未读（1 = 30 天内没刷过） */
  unread: number
  /** 到期复习程度 0..1 */
  due: number
  /** 是否属于复习池 */
  isReview: boolean
}

/** 字符串 → [0,1) 的稳定哈希（FNV-1a 变体，够用且实现只有几行） */
function hash01(a: string, b: string, seed: string): number {
  let h = 2166136261
  const s = a + '|' + b + '|' + seed
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 100000) / 100000
}

/**
 * Gumbel-Top-k 的 key：`utility / τ + Gumbel`。
 *
 * ⚠️ 这是"加权随机抽样"的主流做法：分数高的更容易排前面，但**不是每次同一批**；
 *    同一个 seed 下结果完全可复现（所以能翻页）。
 * ⚠️ 不要换成 `utility + Math.random()` —— 那样每次都变，翻页必重复。
 */
function gumbelKey(utility: number, uid: number, articleId: string, seed: string): number {
  const u = Math.min(0.999999, Math.max(0.000001, hash01(String(uid), articleId, seed)))
  const g = -Math.log(-Math.log(u))
  return utility + 0.35 * g
}

/**
 * 难度匹配度：把标签换成档位序号再与目标序号比（0 = 完全匹配，越大越不匹配）。
 * ⚠️ `level` 仍是**序号语义**（0..5）；调用方只传一个常量目标档。
 */
function levelMatch(difficulty: ArticleLevel, level: number): number {
  const rank = rankOf(difficulty) ?? 2
  return Math.max(0, 1 - Math.abs(rank - level) / 5)
}

function freshScore(publishedAt: Date | null, createdAt: Date): number {
  const at = (publishedAt ?? createdAt).getTime()
  const days = Math.max(0, (Date.now() - at) / (24 * 60 * 60 * 1000))
  return Math.pow(0.5, days / FRESH_HALF_LIFE_DAYS)
}

/** 把 cursor 解成 `{offset, cutoff}`；坏 cursor 当作"从头开始" */
export function decodeCursor(cursor?: string): { offset: number; cutoff: number } {
  if (!cursor) return { offset: 0, cutoff: Date.now() }
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o?: number; c?: number }
    const offset = Number(raw.o)
    const cutoff = Number(raw.c)
    return {
      offset: Number.isFinite(offset) && offset >= 0 ? Math.floor(offset) : 0,
      cutoff: Number.isFinite(cutoff) && cutoff > 0 ? cutoff : Date.now(),
    }
  } catch {
    return { offset: 0, cutoff: Date.now() }
  }
}

export function encodeCursor(offset: number, cutoff: number): string {
  return Buffer.from(JSON.stringify({ o: offset, c: cutoff }), 'utf8').toString('base64url')
}

/** 三路召回 + 合并去重（导出给单测） */
export async function recallCandidates(q: {
  userId: number
  tag?: string
  cutoff: number
}): Promise<Candidate[]> {
  const cutoffDate = new Date(q.cutoff)
  /**
   * ⚠️⚠️ **`published_at` 可能是 NULL**（老内容 / 管理台补录），而 SQL 里
   *    `NULL <= x` 的结果是 NULL（不是 true）⇒ 那些句子会被整条排除。
   *    实测本机 19 条里有 5 条是 NULL：用户刷到 10 句就被告知"没有更多了"。
   * ⇒ 用 `COALESCE(published_at, created_at)` 兜底：没有上线时间的按创建时间算。
   */
  const publishedLike = sql`COALESCE(${articles.publishedAt}, ${articles.createdAt})`
  const base = and(eq(articles.isActive, true), lte(publishedLike, cutoffDate))

  const cols = {
    id: articles.id,
    text: articles.text,
    tags: articles.tags,
    difficulty: articles.difficulty,
    publishedAt: articles.publishedAt,
    createdAt: articles.createdAt,
    theme: articles.theme,
    lang: articles.lang,
    audios: articles.audios,
  }

  /** ① 新内容池 */
  const freshRows = await db
    .select(cols)
    .from(articles)
    .where(base)
    .orderBy(desc(sql`COALESCE(${articles.publishedAt}, ${articles.createdAt})`))
    .limit(RECALL_LIMIT)

  /** ② 高热度池：按参与人数 */
  /**
   * ⚠️ 热度两路都算：**播放量**（听的人多）+ **参与人数**（读的人多）——
   *    只看其中一路会出现"很多人点开但没读"或"读了但从没听"的偏差。
   */
  const hotRows = await db
    .select({
      ...cols,
      hot: sql<number>`COUNT(${participations.id})`,
      playCount: articles.playCount,
    })
    .from(articles)
    .leftJoin(participations, eq(participations.articleId, articles.id))
    .where(base)
    .groupBy(articles.id)
    .orderBy(desc(sql`${articles.playCount} + COUNT(${participations.id})`))
    .limit(RECALL_LIMIT)

  /** ③ 复习池：这个用户到期的句子 */
  const dueRows =
    q.userId > 0
      ? await db
          .select({ articleId: articleViews.articleId, dueAt: articleViews.dueAt, intervalDays: articleViews.intervalDays, lastSeenAt: articleViews.lastSeenAt })
          .from(articleViews)
          .where(and(eq(articleViews.userId, q.userId), lte(articleViews.dueAt, new Date())))
          .orderBy(desc(articleViews.dueAt))
          .limit(RECALL_LIMIT)
      : []

  /** 这个用户的全部浏览记录（判"未读"与"到期"） */
  const views =
    q.userId > 0
      ? await db
          .select({ articleId: articleViews.articleId, lastSeenAt: articleViews.lastSeenAt, dueAt: articleViews.dueAt, intervalDays: articleViews.intervalDays })
          .from(articleViews)
          .where(eq(articleViews.userId, q.userId))
      : []
  const viewById = new Map(views.map((v) => [v.articleId, v]))
  const now = Date.now()

  const merged = new Map<string, Candidate>()
  const add = (row: (typeof freshRows)[number] & { hot?: number }): void => {
    if (!row?.id || merged.has(row.id)) return
    if (!hasContent(row)) return
    const tags = normalizeTags(row.tags)
    if (q.tag && !filterByTags([row], [q.tag]).length) return
    const v = viewById.get(row.id)
    const lastSeen = v?.lastSeenAt ? new Date(v.lastSeenAt).getTime() : 0
    const unread = lastSeen > 0 && now - lastSeen < SEEN_WINDOW_MS ? 0 : 1
    /** 到期程度：越过期越接近 1 */
    let due = 0
    if (v?.dueAt) {
      const dueMs = new Date(v.dueAt).getTime()
      const intervalMs = Math.max(1, Number(v.intervalDays) || 1) * 24 * 60 * 60 * 1000
      due = Math.max(0, Math.min(1, (now - dueMs) / intervalMs))
    }
    merged.set(row.id, {
      articleId: row.id,
      text: String(row.text ?? ''),
      tags,
      difficulty: normalizeLevel(row.difficulty) ?? 'B2',
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      theme: row.theme,
      lang: normalizeLang(row.lang) ?? DEFAULT_LANG,
      audios: row.audios,
      hot: Number(row.hot ?? 0) + Number((row as { playCount?: number }).playCount ?? 0),
      unread,
      due,
      isReview: !!v && due > 0,
    })
  }

  for (const r of freshRows) add(r)
  for (const r of hotRows) add(r)
  for (const r of dueRows) {
    const hit = await db.select(cols).from(articles).where(and(eq(articles.id, r.articleId), base)).limit(1)
    if (hit[0]) add(hit[0])
  }
  return Array.from(merged.values())
}

/**
 * 生成**整条**队列（确定性），然后由调用方按 offset 切片。
 * ⚠️ 分成"整条"而不是"一批"，是为了配额与打散在跨批时也成立（翻页不重排）。
 */
export function orderPlaylist(cands: Candidate[], userId: number, seed: string, tag?: string): Candidate[] {
  const maxHot = Math.max(1, ...cands.map((c) => c.hot))
  const scored = cands.map((c) => {
    const utility =
      W.unread * c.unread +
      W.level * levelMatch(c.difficulty, 3) +
      W.fresh * freshScore(c.publishedAt, c.createdAt) +
      W.hot * (c.hot / maxHot) +
      W.due * c.due +
      /** 分类因子：主标签命中给一点软加权（不是过滤器） */
      (tag && c.tags[0] === tag ? 0.05 : 0) +
      W.random * hash01(String(userId), c.articleId, seed)
    return { c, key: gumbelKey(utility, userId, c.articleId, seed) }
  })

  const byKey = (a: { key: number }, b: { key: number }) => b.key - a.key
  const freshPool = scored.filter((x) => !x.c.isReview && x.c.unread === 1).sort(byKey)
  const reviewPool = scored.filter((x) => x.c.isReview).sort(byKey)
  const explorePool = scored.filter((x) => !x.c.isReview && x.c.unread === 0).sort(byKey)

  /** 按配额拼成一块一块（每块 = 一批），块内按"同标签最多连 2"打散 */
  const out: Candidate[] = []
  const take = (pool: { c: Candidate }[], n: number): Candidate[] => {
    const got: Candidate[] = []
    while (got.length < n && pool.length > 0) got.push(pool.shift()!.c)
    return got
  }
  while (freshPool.length + reviewPool.length + explorePool.length > 0) {
    const block = [...take(freshPool, QUOTA.fresh), ...take(reviewPool, QUOTA.review), ...take(explorePool, QUOTA.explore)]
    if (block.length === 0) break
    out.push(...spread(block))
  }
  return out
}

/** "同标签最多连 2 句"的贪心打散（简单、确定性、不会丢条目） */
export function spread<T extends { tags: string[] }>(items: T[]): T[] {
  const rest = [...items]
  const out: T[] = []
  while (rest.length > 0) {
    let pick = 0
    for (let i = 0; i < rest.length; i++) {
      const tag = rest[i]!.tags[0] ?? ''
      const tail = out.slice(-2).map((x) => x.tags[0] ?? '')
      const sameTag = tail.length === 2 && tail[0] === tag && tail[1] === tag
      if (!sameTag) {
        pick = i
        break
      }
    }
    out.push(rest.splice(pick, 1)[0]!)
  }
  return out
}

/** 主入口 */
export async function buildPlaylist(q: PlaylistQuery): Promise<PlaylistResult> {
  const limit = Math.min(30, Math.max(1, q.limit ?? PLAYLIST_BATCH))
  const { offset, cutoff } = decodeCursor(q.cursor)
  const cands = await recallCandidates({ userId: q.userId, tag: q.tag, cutoff })
  const ordered = orderPlaylist(cands, q.userId, q.seed, q.tag)

  /** 指定句：置顶且不移位（用户点进来就是要看这首） */
  if (q.lockId) {
    const idx = ordered.findIndex((c) => c.articleId === q.lockId)
    if (idx > 0) ordered.unshift(ordered.splice(idx, 1)[0]!)
  }

  const slice = ordered.slice(offset, offset + limit)
  const nextOffset = offset + slice.length
  const items: ArticleCard[] = []
  for (const c of slice) {
    const content = await loadArticleContent(c.articleId)
    items.push({
      articleId: c.articleId,
      text: content?.text ?? c.text,
      translation: content?.translation ?? '',
      difficulty: normalizeLevel(content?.difficulty) ?? c.difficulty,
      lang: (c.lang ?? 'en') as ArticleCard['lang'],
      tags: normalizeTags(content?.tags ?? c.tags),
      audio: (() => {
        const rec = pickAudio(audiosOf(c.audios), null, c.lang)
        const ref = rec ? audioRefOf(rec) : null
        return ref && rec ? { ...ref, durationMs: rec.durationMs } : null
      })(),
      theme: c.theme,
    })
  }

  return {
    items,
    seed: q.seed,
    cursor: encodeCursor(nextOffset, cutoff),
    nextCursor: nextOffset < ordered.length ? encodeCursor(nextOffset, cutoff) : null,
    total: ordered.length,
  }
}
