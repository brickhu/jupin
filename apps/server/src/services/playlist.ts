/**
 * ⭐⭐⭐ **播放列表** —— 「下一首听什么」的唯一实现。
 *
 * ## 排序（用户 2026-12-18 定）
 *
 * **两层、严格先后（不是加权求和）**：
 *   1. **我没参与过**（没有已确认的 participation）的句子**一律先上**，按**累计参与人数**
 *      （已确认、去重 participations 行数，不混播放量）从高到低；**上一轮已刷到过的
 *      （article_views 有曝光）排在没刷到过的后面**，让上一轮的回收对下一轮生效；
 *      同层再看个人适配度
 *      （英语水平 / 历史完播率 / 新鲜度 / 到期 / 关注的人最近跟读）与 seed 噪声。
 *   2. **我参与过的句子**：每 `REREAD_EVERY` 条没参与过的句子**穿插 1 条**强化；第一优先是
 *      **排名被超越**的（当前名次比 `last_rank` 差；没有名次快照的旧行按「榜上有人在前」），
 *      然后按「距上次参与最久 → 参与人数多 → 个人适配度」。
 *
 * ⚠️ 个人适配度（含关注的人最近跟读）只在**同一优先级、同一参与人数**里分先后
 *    （`fitScore`），不是主排序；个人画像在 `loadPlaylistProfile`。
 *
 * ## 召回（四路，各 ≤100）
 *   · 最新内容池：按上线时间倒序（保证新句看得到）
 *   · 热门池：按**累计参与人数**倒序（不掺播放量）
 *   · 复习池：`article_views.due_at <= now` 的到期句
 *   · 关注的人新跟读：我关注的人最近 30 天内**首次**跟读（`participations.firstAt`）的句子
 *     （按最近首次跟读倒序）。它同时给候选附 `followeeCount / followeeNewestAt` 两个特征；
 *     只有没参与过的候选在 `fitScore` 里吃一个 0.1 的小权重（不改主排序）。
 *
 * ## 快照
 * `cutoff` 存在 `cursor` 里：`published_at <= cutoff`；参与人数与完播统计也只算到 cutoff。
 * 排序里的随机项用 `hash(uid, articleId, seed)`。⚠️「我参没参与」「当前名次」是实时读的。
 *
 * ## 分类
 *
 * 分类是**召回层的硬过滤**（不放宽、不混入别的分类），见 `tag` 参数。
 * 主标签（`tags[0]`）命中时给一点点软加权（只在并列时起作用）—— 不是过滤器。
 *
 * ## 推荐权重加成
 * `playlist-weights.ts` 配置全局 / 当天权重加成；只在**默认无范围**推荐流里，
 * 把加成并进统一主权重（`参与人数 + 加成`）；「还没刷到过且没参与」才吃加成。
 * 不再另做「置顶后挪到队首」的特殊排序规则。
 */
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'

import { db } from '../db'
import { articleEvents, articleViews, articles, participations, userFollows, users } from '../db/schema'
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
import { confirmedParticipation } from './participation-filter'
import { loadArticleContent } from './content'
import { audioRefOf } from './standard-audio'
import { audiosOf, pickAudio } from './article-audio'
import { DEFAULT_LEVEL } from './user-level'
import { loadActiveWeightBoosts, effectiveWeightBoostOf } from './playlist-weights'
import { recordArticleViews } from './article-views'

/** 每路召回的上限 */
const RECALL_LIMIT = 100
/** 一批多少条 */
export const PLAYLIST_BATCH = 10
/**
 * ⭐ **并列细排**（`fitScore`）的权重 —— 只在「同一优先级、同一参与人数」时用来分先后。
 * ⚠️ 它不是主排序：主排序见 `orderPlaylist` 的两层（没参与过 → 参与人数）。
 */
export const W = {
  level: 0.5,
  completion: 0.25,
  fresh: 0.1,
  due: 0.1,
  /** 关注的人最近跟读（只看没参与过的候选；权重 0.1，只影响并列细排） */
  followee: 0.1,
} as const
/** 每这么多条「没参与过」的句子后，穿插 1 条参与过的老句强化 */
export const REREAD_EVERY = 5
/** ⭐ 关注的人新跟读信号的时间窗（天）：只看 `firstAt` 在最近这么多天内的 */
export const FOLLOWEE_WINDOW_DAYS = 30
const FOLLOWEE_WINDOW_MS = FOLLOWEE_WINDOW_DAYS * 24 * 60 * 60 * 1000
/** 关注信号的时间衰减半衰期（天） */
const FOLLOWEE_HALF_LIFE_DAYS = 14
/** 几个关注的人跟读算“满信心”（封顶） */
const FOLLOWEE_FULL_COUNT = 3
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
  /** 累计参与人数（只算已确认；participations 一人一句一行） */
  participants: number
  /** 1 = 我参与过（有已确认的 participation 行）；0 = 没参与过 */
  participated: number
  /** 我最近一次参与的时刻（ms）；没参与过 = 0。参与过的句子**越小（越久没碰）越优先** */
  lastParticipatedAt: number
  /** 1 = 我参与过、但排名被超越（当前名次比确认时差 / 没有快照时榜上有人在前） */
  overtaken: number
  /** 到期复习程度 0..1 */
  due: number
  /** ⭐ 最近 30 天内（截至 cutoff）我关注的人里首次跟读过这句的不同人数 */
  followeeCount: number
  /** ⭐ 其中最近一次首次跟读的时刻（ms）；0 = 没有 */
  followeeNewestAt: number
  /** 1 = 我已经刷到过这句（article_views 有曝光行）；0 = 没刷到过 */
  seen?: number
  /** 统一主排序权重 = 参与人数 + 生效的推荐权重加成 */
  weight: number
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
 * ⭐ 关注的人最近跟读的适配度（0..1）—— 只看**我没参与过**的候选。
 *   · 人数：`min(1, followeeCount / 3)`（3 位关注的人跟读算满信心）
 *   · 新鲜度：`0.5 ^ (距离最近首次跟读天数 / 14)`（14 天半衰期；超过 30 天窗口的不计入）
 * 只进 `fitScore`（并列细排），不改「参与人数」主排序。
 */
export function followeeScore(
  c: Pick<Candidate, 'participated' | 'followeeCount' | 'followeeNewestAt'>,
  now: number = Date.now(),
): number {
  if (c.participated !== 0 || c.followeeCount <= 0 || !c.followeeNewestAt) return 0
  const days = Math.max(0, (now - c.followeeNewestAt) / (24 * 60 * 60 * 1000))
  const confidence = Math.min(1, c.followeeCount / FOLLOWEE_FULL_COUNT)
  return confidence * Math.pow(0.5, days / FOLLOWEE_HALF_LIFE_DAYS)
}

/**
 * 个人适配度（**并列细排**，不是主排序）—— 导出给单测。
 * ⚠️ 只在「同样没参与过、参与人数也相同」或「同等老」的候选之间比大小。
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
    W.followee * followeeScore(c, now) +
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

/** 四路召回 + 合并去重（导出给单测） */
export async function recallCandidates(q: {
  userId: number
  tag?: string
  cutoff: number
  /** 需要保证进入候选池的权重加成句（即使不在四路召回的 top 100 里） */
  weightBoosts?: Readonly<Record<string, number>>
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

  /** ⭐ 我关注了谁（`user_follows` 的 PK 前导 follower_id；一次查询） */
  const followeeIds =
    q.userId > 0
      ? (
          await db
            .select({ id: userFollows.followeeId })
            .from(userFollows)
            .where(eq(userFollows.followerId, q.userId))
        ).map((r) => r.id)
      : []
  const followeeWindowStart = new Date(q.cutoff - FOLLOWEE_WINDOW_MS)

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
      and(eq(participations.articleId, articles.id), lte(participations.firstAt, cutoffDate), confirmedParticipation),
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

  /**
   * ④ 关注的人新跟读池：关注的人最近 30 天内**首次跟读**（已确认，`firstAt` 落在窗口内）的句子。
   * 按最近首次跟读倒序取 ≤100 条；窗口两端都跟着 cursor 的 cutoff 快照走。
   */
  const followeeRecentRows =
    followeeIds.length > 0
      ? await db
          .select({ articleId: participations.articleId })
          .from(participations)
          .where(
            and(
              inArray(participations.userId, followeeIds),
              confirmedParticipation,
              gte(participations.firstAt, followeeWindowStart),
              lte(participations.firstAt, cutoffDate),
            ),
          )
          .groupBy(participations.articleId)
          .orderBy(desc(sql`MAX(${participations.firstAt})`), desc(sql`COUNT(*)`))
          .limit(RECALL_LIMIT)
      : []

  /** 这个用户每条句子的复习到期状态（「刷到过」不再参与排序） */
  const views =
    q.userId > 0
      ? await db
          .select({ articleId: articleViews.articleId, dueAt: articleViews.dueAt, intervalDays: articleViews.intervalDays })
          .from(articleViews)
          .where(eq(articleViews.userId, q.userId))
      : []
  const viewById = new Map(views.map((v) => [v.articleId, v]))
  /** 我已确认的参与：判「参没参与过」+ 上次参与时间 + 确认时名次快照 */
  const myParticipations =
    q.userId > 0
      ? await db
          .select({
            articleId: participations.articleId,
            lastAt: participations.lastAt,
            lastRank: participations.lastRank,
          })
          .from(participations)
          .where(and(eq(participations.userId, q.userId), confirmedParticipation))
      : []
  const mineById = new Map(myParticipations.map((p) => [p.articleId, p]))
  const now = Date.now()

  const merged = new Map<string, Candidate>()
  const add = (row: (typeof freshRows)[number]): void => {
    if (!row?.id || merged.has(row.id)) return
    if (!hasContent(row)) return
    const tags = normalizeTags(row.tags)
    if (q.tag && !filterByTags([row], [q.tag]).length) return
    const v = viewById.get(row.id)
    const mine = mineById.get(row.id)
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
      participated: mine ? 1 : 0,
      lastParticipatedAt: mine ? new Date(mine.lastAt).getTime() : 0,
      overtaken: 0,
      due,
      followeeCount: 0,
      followeeNewestAt: 0,
      seen: v ? 1 : 0,
      weight: 0,
    })
  }

  for (const r of freshRows) add(r)
  for (const r of hotRows) add(r)
  /**
   * 复习池 / 关注池只存了 id —— 两路的正文合成一次 `inArray` 查（原复习路是逐条 select 的 N+1）；
   * `add()` 里照样过 `hasContent` / 分类硬过滤。
   */
  const extraIds = [
    ...new Set([
      ...dueRows.map((r) => r.articleId),
      ...followeeRecentRows.map((r) => r.articleId),
      ...Object.keys(q.weightBoosts ?? {}),
    ]),
  ]
  const extraRows =
    extraIds.length > 0
      ? await db.select(cols).from(articles).where(and(inArray(articles.id, extraIds), base))
      : []
  for (const r of extraRows) add(r)

  /**
   * 累计参与人数 + 关注的人跟读特征在合并完之后统一填（只算已确认）—— ⚠️ 不能跟着「先到的那一路」走：
   * 之前 freshRows 先 add，hot 只存在于 hotRows 行里，已存在就 return ⇒ 热度被静默丢了。
   * 这里对**所有**候选按 id 查一次（同样只算 firstAt <= cutoff 的参与）；
   * ⭐ 关注者计数 / 最近首次跟读也用同一条聚合 SQL（CASE WHEN + SUM/MAX）算完，不扫第二遍。
   */
  const ids = Array.from(merged.keys())
  if (ids.length > 0) {
    const followeeMatch =
      followeeIds.length > 0
        ? sql`${inArray(participations.userId, followeeIds)} AND ${gte(participations.firstAt, followeeWindowStart)}`
        : sql`FALSE`
    const counts = await db
      .select({
        articleId: participations.articleId,
        n: sql<number>`COUNT(*)`,
        followeeCount: sql<number>`SUM(CASE WHEN ${followeeMatch} THEN 1 ELSE 0 END)`,
        followeeNewestMs: sql<number>`COALESCE(ROUND(UNIX_TIMESTAMP(MAX(CASE WHEN ${followeeMatch} THEN ${participations.firstAt} END)) * 1000), 0)`,
      })
      .from(participations)
      .where(and(inArray(participations.articleId, ids), lte(participations.firstAt, cutoffDate), confirmedParticipation))
      .groupBy(participations.articleId)
    for (const r of counts) {
      const c = merged.get(r.articleId)
      if (!c) continue
      c.participants = Number(r.n) || 0
      c.followeeCount = Number(r.followeeCount) || 0
      c.followeeNewestAt = Number(r.followeeNewestMs) || 0
    }
  }

  /**
   * ⭐ 我参与过的候选的**当前名次** —— 用来判「排名被超越」。
   * 与榜单同一个三键全序（分数 desc → 达到时刻 asc → userId asc），一次窗口查询算完（不要 N+1）。
   */
  const joinedIds = myParticipations.map((p) => p.articleId).filter((id) => merged.has(id))
  if (joinedIds.length > 0) {
    const result = await db.execute(sql`
      SELECT article_id, cur_rank
      FROM (
        SELECT article_id, user_id,
          ROW_NUMBER() OVER (
            PARTITION BY article_id
            ORDER BY best_score DESC, reached_at ASC, user_id ASC
          ) AS cur_rank
        FROM participations
        WHERE best_submission_id IS NOT NULL
          AND article_id IN (${sql.join(joinedIds.map((id) => sql`${id}`), sql`, `)})
      ) t
      WHERE user_id = ${q.userId}
    `)
    /** mysql2 的 db.execute 返回 `[rows, fields]`（drizzle 的 TS 类型没对上这个形状） */
    const rankRows = result[0] as unknown as Array<{ article_id: string; cur_rank: number }>
    const rankById = new Map(rankRows.map((r) => [r.article_id, Number(r.cur_rank)]))
    for (const p of myParticipations) {
      const c = merged.get(p.articleId)
      if (c) c.overtaken = wasOvertaken(p.lastRank, rankById.get(p.articleId)) ? 1 : 0
    }
  }
  /** 统一主排序权重：基础参与人数 + 未被刷到 / 未参与才生效的推荐权重加成 */
  for (const c of merged.values()) {
    c.weight = c.participants + effectiveWeightBoostOf(Number(q.weightBoosts?.[c.articleId]) || 0, c)
  }
  return Array.from(merged.values())
}

/**
 * 「排名被超越」判据：
 *   · 有确认时快照（`participations.last_rank`）⇒ 当前名次 > 当时名次就是被超越了；
 *   · 旧数据没有快照（null）⇒ 退而看「榜上有没有人在我前面」（当前名次 > 1）。
 * 没参与过（currentRank 为空）一律 false。
 */
export function wasOvertaken(
  lastRank: number | null | undefined,
  currentRank: number | null | undefined,
): boolean {
  const cur = Number(currentRank)
  if (!Number.isFinite(cur) || cur <= 0) return false
  const last = Number(lastRank)
  if (lastRank === null || lastRank === undefined || !Number.isFinite(last) || last <= 0) return cur > 1
  return cur > last
}

/**
 * 生成**整条**队列（确定性），然后由调用方按 offset 切片。
 *
 * ⚠️ 两层排序（用户 2026-12-18 定，**不是加权求和**）：
 *   ① 我没参与过的句子一律先上：参与人数从高到低 → 个人适配度 → seed 噪声；
 *   ② 每 `REREAD_EVERY` 条没参与过的句子穿插 1 条我参与过的：排名被超越 → 距上次参与最久 →
 *      参与人数多 → 适配度 → seed 噪声。没参与过的用完后就按这个次序接上参与过的。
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

  const notJoined = cands
    .filter((c) => c.participated === 0)
    /**
     * ⭐ 未参与里的**未刷到优先**（用户 2026-12-30 定）：
     *    上一轮刷到过（article_views 有曝光）的句子排到没刷到过的后面；
     *    同层仍按统一权重（参与人数 + 加成）→ 个人适配度 → seed。
     *    未曝光池用完后，看过的句子照常在原权重里正常排序。
     */
    .sort((a, b) => (a.seen ?? 0) - (b.seen ?? 0) || b.weight - a.weight || byFitThenTie(a, b))
  const joined = cands
    .filter((c) => c.participated === 1)
    .sort(
      (a, b) =>
        b.overtaken - a.overtaken ||
        a.lastParticipatedAt - b.lastParticipatedAt ||
        b.participants - a.participants ||
        byFitThenTie(a, b),
    )

  const out: Candidate[] = []
  let r = 0
  for (let i = 0; i < notJoined.length; i++) {
    out.push(notJoined[i]!)
    if ((i + 1) % REREAD_EVERY === 0 && r < joined.length) out.push(joined[r++]!)
  }
  while (r < joined.length) out.push(joined[r++]!)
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
  /** 无范围限制的默认推荐流才读取权重加成（分类等限定范围不加成） */
  const weightBoosts = q.tag ? {} : await loadActiveWeightBoosts(new Date(cutoff))
  const cands = await recallCandidates({ userId: q.userId, tag: q.tag, cutoff, weightBoosts })
  const profile = await loadPlaylistProfile(q.userId, cutoff)
  const ordered = orderPlaylist(cands, q.userId, q.seed, q.tag, profile, cutoff)

  /** 指定句：置顶且不移位（用户点进来就是要看这首） */
  if (q.lockId) {
    const idx = ordered.findIndex((c) => c.articleId === q.lockId)
    if (idx > 0) ordered.unshift(ordered.splice(idx, 1)[0]!)
  }

  const slice = ordered.slice(offset, offset + limit)
  const nextOffset = offset + slice.length
  /**
   * ⭐ 带权重加成的句子**下发即回收**（用户 2026-12-30 定）：
   *    第一页返回给用户就记一条曝光，下一次打开加成归零；
   *    不再依赖客户端在消失 / 关小程序时把曝光请求送完。
   *    （仅登录用户；记失败不阻塞推荐返回。）
   */
  if (offset === 0 && q.userId > 0) {
    const consumed = slice
      .filter((c) => effectiveWeightBoostOf(Number(weightBoosts[c.articleId]) || 0, c) > 0)
      .map((c) => c.articleId)
    if (consumed.length > 0) {
      try {
        await recordArticleViews(q.userId, consumed.map((articleId) => ({ articleId })))
      } catch {
        /* 曝光回收失败不阻塞本次推荐；客户端仍会补报 */
      }
    }
  }
  const items: ArticleCard[] = []
  for (const c of slice) {
    const content = await loadArticleContent(c.articleId)
    items.push({
      articleId: c.articleId,
      text: content?.text ?? c.text,
      author: content?.author ?? null,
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
