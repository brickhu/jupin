/**
 * ⭐⭐⭐ **播放列表** —— 「下一首听什么」的唯一实现。
 *
 * ## 排序（用户 2026-12-17 定）
 *
 * **两层、严格先后（不是加权求和）**：
 *   1. **没刷到过**（本轮 cutoff 前没有 article_views 行）的句子**一律先上**，按**累计参与人数**
 *      （去重 participations 行数，不混播放量）从高到低；人数相同的才看个人适配度
 *      （英语水平 / 历史完播率 / 新鲜度 / 到期）与 seed 噪声。
 *   2. **老句重读**：已刷到过的句子每 `REREAD_EVERY` 条新句**穿插 1 条**；按
 *      「距上次参与最久 → 参与人数多 → 个人适配度」排序。
 *
 * ⚠️ 英语水平 / 历史完播率只在**同一优先级、同一参与人数**里分先后（`fitScore`），
 *    不是主排序；个人画像在 `loadPlaylistProfile`。
 *
 * ## 召回（三路，各 ≤100）
 *   · 最新内容池：按上线时间倒序（保证新句看得到）
 *   · 热门池：按**累计参与人数**倒序（不掺播放量）
 *   · 复习池：`article_views.due_at <= now` 的到期句
 *
 * ## 快照（为什么不串页）
 * `cutoff` 存在 `cursor` 里：`published_at <= cutoff`；**firstSeenAt <= cutoff 才算"刷到过"**；
 * 参与人数与完播统计也只算到 cutoff。本轮开始后才发生的浏览/播放不会把句子从「没刷到过」
 * 翻成「刷到过」⇒ 同一轮的 offset 不漂。排序里的随机项用 `hash(uid, articleId, seed)`。
 *
 * ## 分类
 *
 * 分类是**召回层的硬过滤**（不放宽、不混入别的分类），见 `tag` 参数。
 * 主标签（`tags[0]`）命中时给一点点软加权（只在并列时起作用）—— 不是过滤器。
 */
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm'

import { db } from '../db'
import { articleEvents, articleViews, articles, participations, users } from '../db/schema'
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
import { DEFAULT_LEVEL } from './user-level'

/** 每路召回的上限 */
const RECALL_LIMIT = 100
/** 一批多少条 */
export const PLAYLIST_BATCH = 10
/**
 * ⭐ **并列细排**（`fitScore`）的权重 —— 只在「同一优先级、同一参与人数」时用来分先后。
 * ⚠️ 它不是主排序：主排序见 `orderPlaylist` 的两层（没刷到过 → 参与人数）。
 */
export const W = {
  level: 0.5,
  completion: 0.25,
  fresh: 0.1,
  due: 0.1,
} as const
/** 每这么多条「没刷到过」的新句后，穿插 1 条已刷到过的老句重读 */
export const REREAD_EVERY = 5
/** 新鲜度衰减半衰期（天） */
const FRESH_HALF_LIFE_DAYS = 14
/** 历史完播率的平滑：每个难度档先按中性 50% 补这么多次「播放」再算 */
const COMPLETION_PRIOR_PLAYS = 5
const NEUTRAL_COMPLETION = 0.5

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
  /** 累计参与人数（去重；participations 一人一句一行） */
  participants: number
  /** 1 = 本轮开始前（cutoff）没刷到过；0 = 刷到过 */
  unseen: number
  /**
   * 「最近参与 / 刷到」的时刻（ms）：有参与用 participations.lastAt，没参与过用
   * articleViews.lastSeenAt —— 老句重读时**越小（越久没碰）越优先**。
   */
  lastTouchedAt: number
  /** 到期复习程度 0..1 */
  due: number
}

/** 推荐的个人画像：英语水平 + 历史完播率 */
export interface PlaylistProfile {
  /** 目标难度档位 0..5（users.level − 1）；匿名 / 没有档案时用 DEFAULT_LEVEL − 1 */
  levelRank: number
  /** 各难度档（0=A1 … 5=C2）的历史完播率；null = 这一档还没播过 */
  completionByRank: ReadonlyArray<number | null>
}

/** 没有个人画像（匿名 / 新用户）时的中性档 */
export const DEFAULT_PROFILE: PlaylistProfile = {
  levelRank: DEFAULT_LEVEL - 1,
  completionByRank: [],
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
 * 难度匹配度：把标签换成档位序号再与目标序号比（0 = 完全匹配，越大越不匹配）。
 * ⚠️ `targetRank` 是**序号语义**（0..5 = A1..C2）；调用方传 `users.level − 1`。
 */
function levelMatch(difficulty: ArticleLevel, targetRank: number): number {
  const rank = rankOf(difficulty) ?? 2
  return Math.max(0, 1 - Math.abs(rank - targetRank) / 5)
}

function freshScore(publishedAt: Date | null, createdAt: Date, now: number): number {
  const at = (publishedAt ?? createdAt).getTime()
  const days = Math.max(0, (now - at) / (24 * 60 * 60 * 1000))
  return Math.pow(0.5, days / FRESH_HALF_LIFE_DAYS)
}

/**
 * 个人适配度（**并列细排**，不是主排序）—— 导出给单测。
 * ⚠️ 只在「同样没刷到过、参与人数也相同」或「同等老」的候选之间比大小。
 */
export function fitScore(
  c: Candidate,
  profile: PlaylistProfile,
  tag?: string,
  now: number = Date.now(),
): number {
  const rank = rankOf(c.difficulty) ?? 2
  const completion = profile.completionByRank[rank] ?? NEUTRAL_COMPLETION
  return (
    W.level * levelMatch(c.difficulty, profile.levelRank) +
    W.completion * completion +
    W.fresh * freshScore(c.publishedAt, c.createdAt, now) +
    W.due * c.due +
    /** 分类因子：主标签命中给一点点软加权（不是过滤器） */
    (tag && c.tags[0] === tag ? 0.05 : 0)
  )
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

  /**
   * ② 高参与池：按**累计参与人数**（participations 一人一句一行 ⇒ COUNT 就是去重人数）。
   * ⚠️ 不掺播放量：播放是「点开听」，参与是「真的读过」。
   * ⚠️ `firstAt <= cutoff` 快照：本轮新产生的参与不改本轮排序。
   */
  const hotRows = await db
    .select(cols)
    .from(articles)
    .leftJoin(
      participations,
      and(eq(participations.articleId, articles.id), lte(participations.firstAt, cutoffDate)),
    )
    .where(base)
    .groupBy(articles.id)
    .orderBy(desc(sql`COUNT(${participations.userId})`), desc(articles.id))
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

  /** 这个用户的全部浏览记录（判「本轮开始前刷到过没」与「到期」） */
  const views =
    q.userId > 0
      ? await db
          .select({ articleId: articleViews.articleId, firstSeenAt: articleViews.firstSeenAt, lastSeenAt: articleViews.lastSeenAt, dueAt: articleViews.dueAt, intervalDays: articleViews.intervalDays })
          .from(articleViews)
          .where(eq(articleViews.userId, q.userId))
      : []
  const viewById = new Map(views.map((v) => [v.articleId, v]))
  /** 我在每句上的最近一次参与时刻（participations.lastAt = 最近一次已出分挑战） */
  const myParticipations =
    q.userId > 0
      ? await db
          .select({ articleId: participations.articleId, lastAt: participations.lastAt })
          .from(participations)
          .where(eq(participations.userId, q.userId))
      : []
  const lastParticipatedAt = new Map(myParticipations.map((p) => [p.articleId, new Date(p.lastAt).getTime()]))
  const now = Date.now()

  const merged = new Map<string, Candidate>()
  const add = (row: (typeof freshRows)[number]): void => {
    if (!row?.id || merged.has(row.id)) return
    if (!hasContent(row)) return
    const tags = normalizeTags(row.tags)
    if (q.tag && !filterByTags([row], [q.tag]).length) return
    const v = viewById.get(row.id)
    /** 「刷到过」= 本轮 cutoff 之前就有 article_views 行（播放事件也会建行）；之后的不算 */
    const seenBefore = !!v?.firstSeenAt && new Date(v.firstSeenAt).getTime() <= q.cutoff
    const lastSeenAt = v?.lastSeenAt ? new Date(v.lastSeenAt).getTime() : 0
    const lastAt = lastParticipatedAt.get(row.id) ?? 0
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
      participants: 0,
      unseen: seenBefore ? 0 : 1,
      /** 有参与过就按「最近一次参与」；只刷到没参与过 ⇒ 退回用最近一次刷到 */
      lastTouchedAt: lastAt || lastSeenAt,
      due,
    })
  }

  for (const r of freshRows) add(r)
  for (const r of hotRows) add(r)
  for (const r of dueRows) {
    const hit = await db.select(cols).from(articles).where(and(eq(articles.id, r.articleId), base)).limit(1)
    if (hit[0]) add(hit[0])
  }

  /**
   * 参与人数在合并完之后统一填 —— ⚠️ 不能跟着「先到的那一路」走：
   * 之前 freshRows 先 add，hot 只存在于 hotRows 行里，已存在就 return ⇒ 热度被静默丢了。
   * 这里对**所有**候选按 id 查一次（同样只算 firstAt <= cutoff 的参与）。
   */
  const ids = Array.from(merged.keys())
  if (ids.length > 0) {
    const counts = await db
      .select({ articleId: participations.articleId, n: sql<number>`COUNT(*)` })
      .from(participations)
      .where(and(inArray(participations.articleId, ids), lte(participations.firstAt, cutoffDate)))
      .groupBy(participations.articleId)
    for (const r of counts) {
      const c = merged.get(r.articleId)
      if (c) c.participants = Number(r.n) || 0
    }
  }
  return Array.from(merged.values())
}

/**
 * 生成**整条**队列（确定性），然后由调用方按 offset 切片。
 *
 * ⚠️ 两层排序（用户 2026-12-17 定，**不是加权求和**）：
 *   ① 没刷到过的句子一律先上：参与人数从高到低 → 个人适配度 → seed 噪声；
 *   ② 每 `REREAD_EVERY` 条新句穿插 1 条老句重读：距上次参与最久 → 参与人数多 → 适配度 → seed 噪声。
 *   新句用完后就按老句的次序接上去。
 */
export function orderPlaylist(
  cands: Candidate[],
  userId: number,
  seed: string,
  tag?: string,
  profile: PlaylistProfile = DEFAULT_PROFILE,
  now: number = Date.now(),
): Candidate[] {
  const fit = new Map<string, number>()
  const tie = new Map<string, number>()
  for (const c of cands) {
    fit.set(c.articleId, fitScore(c, profile, tag, now))
    tie.set(c.articleId, hash01(String(userId), c.articleId, seed))
  }
  const byFitThenTie = (a: Candidate, b: Candidate): number =>
    fit.get(b.articleId)! - fit.get(a.articleId)! || tie.get(b.articleId)! - tie.get(a.articleId)!

  const unseen = cands
    .filter((c) => c.unseen === 1)
    .sort((a, b) => b.participants - a.participants || byFitThenTie(a, b))
  const reread = cands
    .filter((c) => c.unseen === 0)
    .sort((a, b) => a.lastTouchedAt - b.lastTouchedAt || b.participants - a.participants || byFitThenTie(a, b))

  const out: Candidate[] = []
  let r = 0
  for (let i = 0; i < unseen.length; i++) {
    out.push(unseen[i]!)
    if ((i + 1) % REREAD_EVERY === 0 && r < reread.length) out.push(reread[r++]!)
  }
  while (r < reread.length) out.push(reread[r++]!)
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

/**
 * 推荐的个人画像：英语水平（users.level）+ 各难度档历史完播率（article_events）。
 * ⚠️ 完播率用「播了几次 / 播完几次」的事件比，不是估的；样本少按中性 50% 平滑。
 * ⚠️ 只算 cutoff 之前的行为 —— 本轮内的新播放不改变本轮排序。
 */
export async function loadPlaylistProfile(userId: number, cutoff: number): Promise<PlaylistProfile> {
  if (!Number.isFinite(userId) || userId <= 0) return DEFAULT_PROFILE
  const [u] = await db.select({ level: users.level }).from(users).where(eq(users.id, userId)).limit(1)
  const rawLevel = Number(u?.level)
  const levelRank =
    Number.isFinite(rawLevel) && rawLevel >= 1 && rawLevel <= 6 ? rawLevel - 1 : DEFAULT_PROFILE.levelRank

  const rows = await db
    .select({ difficulty: articles.difficulty, kind: articleEvents.kind, n: sql<number>`COUNT(*)` })
    .from(articleEvents)
    .innerJoin(articles, eq(articles.id, articleEvents.articleId))
    .where(
      and(
        eq(articleEvents.userId, userId),
        inArray(articleEvents.kind, ['play', 'complete']),
        lte(articleEvents.at, new Date(cutoff)),
      ),
    )
    .groupBy(articles.difficulty, articleEvents.kind)

  const tally: Array<{ play: number; complete: number } | null> = Array.from({ length: 6 }, () => null)
  for (const r of rows) {
    const rank = rankOf(r.difficulty)
    if (rank === null) continue
    let t = tally[rank]
    if (!t) {
      t = { play: 0, complete: 0 }
      tally[rank] = t
    }
    const n = Number(r.n) || 0
    if (r.kind === 'play') t.play += n
    else if (r.kind === 'complete') t.complete += n
  }

  const completionByRank = tally.map((t) => {
    if (!t || t.play <= 0) return null
    const complete = Math.min(t.complete, t.play)
    /** 平滑到中性 50%：1 次样本不至于给 1.0 / 0.0 的极端值 */
    return (complete + NEUTRAL_COMPLETION * COMPLETION_PRIOR_PLAYS) / (t.play + COMPLETION_PRIOR_PLAYS)
  })
  return { levelRank, completionByRank }
}

/** 主入口 */
export async function buildPlaylist(q: PlaylistQuery): Promise<PlaylistResult> {
  const limit = Math.min(30, Math.max(1, q.limit ?? PLAYLIST_BATCH))
  const { offset, cutoff } = decodeCursor(q.cursor)
  const cands = await recallCandidates({ userId: q.userId, tag: q.tag, cutoff })
  const profile = await loadPlaylistProfile(q.userId, cutoff)
  const ordered = orderPlaylist(cands, q.userId, q.seed, q.tag, profile, cutoff)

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
