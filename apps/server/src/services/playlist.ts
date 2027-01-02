/**
 * ⭐⭐⭐ **播放列表** —— 「下一首听什么」的唯一实现。
 *
 * ## 配额 + 加权随机（用户 2027-01-02 定）
 *
 * 每 10 条按槽位配额抽（`QUOTA_PLAN`）：
 *   未看新句 4 · 已看未读回收 2 · 参与过复习 2 · 探索 1 · 时段偏好 1。
 * 槽位是配额，不是硬层优先；某池不够时由其它池按序补齐。
 *
 * 槽位内按 `体验分 + T × Gumbel(seed, userId, articleId)` 无放回抽样。
 * 体验分：参与人数 + 运营加成（对数压缩）、难度 / 完播 / 主标签偏好 / 关注 / 新鲜度 /
 * 到期 / 被超越 − 曝光疲劳（lastSeenAt / impressions）。同 seed 可复现，不同 seed 首屏可变。
 *
 * 时段偏好（北京时间）：05:00–10:59 偏「燃」；18:00–04:59 偏「治愈」；
 * 时段标签同时进体验分与每批 1 个时段槽。分类是召回层硬过滤。
 *
 * 匿名请求可带 `seenIds`（本地最近浏览，≤50）：只对 userId=0 生效，
 * 折算为「已看过 + 最近曝光疲劳」，不写 article_views。
 *
 * ## 会话快照
 * 首屏把整轮有序 articleId 写入 `playlist_sessions`（24h）；同一 seed 后续页按快照切片，
 * 本轮曝光 / 参与 / 名次只影响下一轮。cursor 里带 offset、cutoff、seed。
 *
 * ## 召回（五路，各 ≤100）
 *   最新内容池 / 累计参与人数池 / 到期复习池 / 关注的人最近 30 天首次跟读池 /
 *   随机探索池（长尾保底）。published_at、参与人数与完播统计都算到 cursor 的 cutoff。
 *
 * ## 推荐权重加成
 * `playlist-weights.ts` 配置全局 / 当天权重加成；只在默认无范围推荐流里，加成并进
 * `weight = 参与人数 + 加成`，参与人数与加成一起做对数压缩。
 */
import { randomUUID } from 'node:crypto'
import { and, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm'

import { db } from '../db'
import {
  articleEvents,
  articleViews,
  articles,
  participations,
  playlistSessions,
  userFollows,
  users,
} from '../db/schema'
import type { ArticleCard, ArticleLevel, ArticleTheme } from '@jushuo/shared'
import {
  APP_TZ_OFFSET_MINUTES,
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
/**
 * ⭐ 每 10 条一批的槽位计划（顺序即输出顺序）：
 * 未看新句 4 · 时段偏好 1 · 已看未读回收 2 · 参与过复习 2 · 探索 1。
 * 槽位是**配额**，不是硬层优先；某池不够时 `orderPlaylist` 用其它池按序补齐。
 */
export const QUOTA_PLAN = [
  'new',
  'time',
  'recycle',
  'new',
  'review',
  'explore',
  'new',
  'recycle',
  'new',
  'review',
] as const
export type QuotaBucket = (typeof QUOTA_PLAN)[number]
export const PLAYLIST_QUOTA: Record<QuotaBucket, number> = {
  new: 4,
  recycle: 2,
  review: 2,
  explore: 1,
  time: 1,
}
/** 一批多少条（= 一个槽位计划的长度） */
export const PLAYLIST_BATCH = QUOTA_PLAN.length
/** 匿名请求随播放列表带来的本地最近浏览 id 上限 */
export const PLAYLIST_SEEN_IDS_LIMIT = 50
/**
 * ⭐ 个人适配度 `fitScore` 的权重 —— 它是槽位内体验分的一部分（不再是“并列细排”）。
 */
export const W = {
  level: 0.5,
  completion: 0.25,
  fresh: 0.1,
  due: 0.1,
  /** 关注的人最近跟读（只看没参与过的候选；权重 0.1） */
  followee: 0.1,
  /** 主标签偏好（用户在该标签上的历史完播率，中性 0.5 向两边展开） */
  tagAffinity: 0.1,
} as const
const DAY_MS = 24 * 60 * 60 * 1000
/**
 * ⭐ 加权随机系数 `T`：槽位内按 `体验分 + T × Gumbel` 排序。
 * `T = 0` 退化为确定排序；越大越随机。起点值 6（可调）。
 */
export const SAMPLE_TEMPERATURE = 6
/** 参与人数 + 运营加成的对数压缩系数（有效热度指数 = POPULARITY_SCALE / SAMPLE_TEMPERATURE ≈ 0.67） */
export const POPULARITY_SCALE = 4
/** 个人适配度放大系数 */
export const FIT_SCALE = 10
/** 时段偏好标签的体验分加成 */
export const TIME_TAG_SCORE = 4
/** 曝光疲劳：最近一次曝光的指数衰减（天数，3 天半衰期） */
export const EXPOSURE_RECENT_SCORE = 4
export const EXPOSURE_RECENT_HALF_LIFE_DAYS = 3
/** 曝光疲劳：累计曝光次数的对数惩罚 */
export const EXPOSURE_IMPRESSION_SCORE = 1.5
/** 参与过复习槽：被超越 / 到期 / 距上次参与的加成 */
export const OVERTAKEN_SCORE = 10
export const DUE_SCORE = 4
export const PARTICIPATION_GAP_SCORE = 4
/** 探索槽：低曝光 / 低参与 / 新鲜 / 适配度的权重 */
export const EXPLORE_EXPOSURE_SCORE = 3
export const EXPLORE_POPULARITY_SCORE = 2
export const EXPLORE_FRESH_SCORE = 2
export const EXPLORE_FIT_FACTOR = 0.5
/** 时段偏好（北京时间，按小时）：早间偏「燃」，夜间偏「治愈」，其余中性 */
export const MORNING_TAGS = ['燃'] as const
export const NIGHT_TAGS = ['治愈'] as const
/** 会话快照保留时长（毫秒） */
const PLAYLIST_SESSION_TTL_MS = 24 * 60 * 60 * 1000
/** ⭐ 关注的人新跟读信号的时间窗（天）：只看 `firstAt` 在最近这么多天内的 */
export const FOLLOWEE_WINDOW_DAYS = 30
const FOLLOWEE_WINDOW_MS = FOLLOWEE_WINDOW_DAYS * DAY_MS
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
  /** 匿名客户端带来的本地最近浏览 id（≤50）；登录用户忽略 */
  seenIds?: string[]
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
  /** 累计曝光次数（article_views.impressions）；匿名来自 seenIds 时按 1 算 */
  impressions: number
  /** 最近一次曝光时刻（ms）；没曝光过 = 0 */
  lastSeenAt: number
  /** 体验分里的权重基数 = 参与人数 + 生效的推荐权重加成 */
  weight: number
}

/** 排序输出：附带它落到的配额槽位（给单测与调试看） */
export type OrderedCandidate = Candidate & { slot: QuotaBucket }

/** 推荐的个人画像：英语水平 + 各难度档完播率 + 主标签偏好 */
export interface PlaylistProfile {
  /** 目标难度档位 0..5（users.level − 1）；匿名 / 没有档案时用 DEFAULT_LEVEL − 1 */
  levelRank: number
  /** 各难度档（0=A1 … 5=C2）的历史完播率；null = 这一档还没播过 */
  completionByRank: ReadonlyArray<number | null>
  /** 主标签 → 平滑后的历史完播率（0..1）；没样本的标签不出现 */
  tagAffinity: Readonly<Record<string, number>>
}

/** 没有个人画像（匿名 / 新用户）时的中性档 */
export const DEFAULT_PROFILE: PlaylistProfile = {
  levelRank: DEFAULT_LEVEL - 1,
  completionByRank: [],
  tagAffinity: {},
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

/** 北京时间的小时（0..23）—— 容器本地时区/UTC 都不可信，按固定偏移切 */
export function beijingHour(at: Date): number {
  return new Date(at.getTime() + APP_TZ_OFFSET_MINUTES * 60_000).getUTCHours()
}

/**
 * ⭐ 当前时段的偏好标签（北京时间）：
 *   · 05:00–10:59 → 「燃」
 *   · 18:00–04:59 → 「治愈」
 *   · 其余（11:00–17:59）→ 无偏好
 */
export function timeTagsAt(at: Date): readonly string[] {
  const hour = beijingHour(at)
  if (hour >= 5 && hour < 11) return MORNING_TAGS
  if (hour >= 18 || hour < 5) return NIGHT_TAGS
  return []
}

/** 候选是否命中当前时段的偏好标签（命中任意一个标签即可） */
export function matchesTimeTags(c: Pick<Candidate, 'tags'>, at: Date): boolean {
  const tags = timeTagsAt(at)
  if (tags.length === 0) return false
  return c.tags.some((tag) => tags.includes(tag))
}

/**
 * ⭐ 曝光疲劳（0 起，越大越应该往后放）：
 *   · 最近一次曝光越近越高（3 天半衰期）；
 *   · 累计曝光次数越多越高（对数）。
 * 没曝光过（seen=0）为 0。匿名本地 `seenIds` 在召回时折算成 seen=1 + 最近曝光。
 */
export function exposureFatigue(
  c: Pick<Candidate, 'seen' | 'lastSeenAt' | 'impressions'>,
  now: number = Date.now(),
): number {
  if ((c.seen ?? 0) === 0) return 0
  const last = c.lastSeenAt > 0 ? c.lastSeenAt : now
  const days = Math.max(0, (now - last) / DAY_MS)
  return (
    EXPOSURE_RECENT_SCORE * Math.pow(0.5, days / EXPOSURE_RECENT_HALF_LIFE_DAYS) +
    EXPOSURE_IMPRESSION_SCORE * Math.log1p(Math.max(0, c.impressions || 0))
  )
}

/** 主标签偏好（中性 0.5 向两边展开为 -1..1；没有该标签样本 = 0） */
function tagAffinityScore(c: Pick<Candidate, 'tags'>, profile: PlaylistProfile): number {
  const primary = c.tags[0]
  if (!primary) return 0
  const value = profile.tagAffinity?.[primary]
  if (value === undefined) return 0
  return (value - NEUTRAL_COMPLETION) * 2
}

/**
 * ⭐ 关注的人最近跟读的适配度（0..1）—— 只看**我没参与过**的候选。
 *   · 人数：`min(1, followeeCount / 3)`（3 位关注的人跟读算满信心）
 *   · 新鲜度：`0.5 ^ (距离最近首次跟读天数 / 14)`（14 天半衰期；超过 30 天窗口的不计入）
 * 进入槽位内的体验分（不再只是并列细排）。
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

/** 个人适配度（槽位内体验分的一部分）—— 导出给单测。 */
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
    W.tagAffinity * tagAffinityScore(c, profile) +
    /** 分类因子：主标签命中给一点点软加权（不是过滤器） */
    (tag && c.tags[0] === tag ? 0.05 : 0)
  )
}

/**
 * 槽位内体验分：参与人数+加成（对数压缩）、适配度、时段偏好 − 曝光疲劳。
 * 这是**排序的随机抽样权重**（`exp(score / T)`），不再是硬优先键。
 */
export function candidateUtility(
  c: Candidate,
  profile: PlaylistProfile,
  tag: string | undefined,
  now: number,
): number {
  return (
    POPULARITY_SCALE * Math.log1p(Math.max(0, c.weight)) +
    FIT_SCALE * fitScore(c, profile, tag, now) +
    (matchesTimeTags(c, new Date(now)) ? TIME_TAG_SCORE : 0) -
    exposureFatigue(c, now)
  )
}

/** 参与过复习槽的体验分：在通用分上加强被超越 / 到期 / 距上次参与最久 */
export function reviewUtility(
  c: Candidate,
  profile: PlaylistProfile,
  tag: string | undefined,
  now: number,
): number {
  const gapDays = c.lastParticipatedAt > 0 ? Math.max(0, (now - c.lastParticipatedAt) / DAY_MS) : 30
  return (
    candidateUtility(c, profile, tag, now) +
    (c.overtaken ? OVERTAKEN_SCORE : 0) +
    DUE_SCORE * Math.max(0, Math.min(1, c.due)) +
    PARTICIPATION_GAP_SCORE * Math.min(1, gapDays / 30)
  )
}

/**
 * 探索槽的体验分：故意**不按参与人数排**，偏向低曝光、新鲜与一点点适配度，
 * 让长尾句/新句有出头机会（再由 Gumbel 噪声随机）。
 */
export function exploreUtility(
  c: Candidate,
  profile: PlaylistProfile,
  tag: string | undefined,
  now: number,
): number {
  return (
    -EXPLORE_EXPOSURE_SCORE * Math.log1p(Math.max(0, c.impressions || 0)) -
    EXPLORE_POPULARITY_SCORE * Math.log1p(Math.max(0, c.participants)) +
    EXPLORE_FRESH_SCORE * freshScore(c.publishedAt, c.createdAt, now) +
    EXPLORE_FIT_FACTOR * FIT_SCALE * fitScore(c, profile, tag, now) +
    (matchesTimeTags(c, new Date(now)) ? TIME_TAG_SCORE : 0)
  )
}

/** 字符串哈希 → [0,1) 的 Gumbel(0,1) 噪声（同一 seed 可复现） */
export function gumbelNoise(userId: number, articleId: string, seed: string): number {
  const u = hash01(String(userId), articleId, seed)
  const clamped = Math.min(1 - 1e-9, Math.max(1e-9, u))
  return -Math.log(-Math.log(clamped))
}

/** 把 cursor 解成 `{offset, cutoff, seed?}`；坏 cursor 当作"从头开始" */
export function decodeCursor(cursor?: string): { offset: number; cutoff: number; seed?: string } {
  if (!cursor) return { offset: 0, cutoff: Date.now() }
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      o?: number
      c?: number
      s?: string
    }
    const offset = Number(raw.o)
    const cutoff = Number(raw.c)
    return {
      offset: Number.isFinite(offset) && offset >= 0 ? Math.floor(offset) : 0,
      cutoff: Number.isFinite(cutoff) && cutoff > 0 ? cutoff : Date.now(),
      ...(typeof raw.s === 'string' && raw.s ? { seed: raw.s } : {}),
    }
  } catch {
    return { offset: 0, cutoff: Date.now() }
  }
}

export function encodeCursor(offset: number, cutoff: number, seed?: string): string {
  const payload = seed ? { o: offset, c: cutoff, s: seed } : { o: offset, c: cutoff }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

/** 五路召回 + 合并去重（导出给单测） */
export async function recallCandidates(q: {
  userId: number
  tag?: string
  cutoff: number
  /** 需要保证进入候选池的权重加成句（即使不在五路召回的 top 100 里） */
  weightBoosts?: Readonly<Record<string, number>>
  /** 匿名客户端带来的本地最近浏览 id；只对 userId=0 生效 */
  seenIds?: readonly string[]
  /** 会话快照里已经排好的 id：必须保证都拉进候选（后续页按快照切片） */
  forceIds?: readonly string[]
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

  /**
   * ⑤ 随机探索池：不按热度/到期/关注筛，给长尾句一个进入候选的入口。
   * ⚠️ 每轮只在首屏算一次（随后写入会话快照），所以 RAND() 不会让翻页漂移。
   */
  const randomRows = await db
    .select(cols)
    .from(articles)
    .where(base)
    .orderBy(sql`RAND()`)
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

  /** 这个用户的曝光/复习状态：seen、曝光次数、最近曝光、到期 */
  const views =
    q.userId > 0
      ? await db
          .select({
            articleId: articleViews.articleId,
            dueAt: articleViews.dueAt,
            intervalDays: articleViews.intervalDays,
            impressions: articleViews.impressions,
            lastSeenAt: articleViews.lastSeenAt,
          })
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
  /** 匿名本地最近浏览（登录用户忽略）：只读，不写 article_views */
  const localSeen =
    q.userId > 0 ? new Set<string>() : new Set((q.seenIds ?? []).map((id) => String(id).trim()).filter(Boolean))

  const merged = new Map<string, Candidate>()
  const add = (row: (typeof freshRows)[number]): void => {
    if (!row?.id || merged.has(row.id)) return
    if (!hasContent(row)) return
    const tags = normalizeTags(row.tags)
    if (q.tag && !filterByTags([row], [q.tag]).length) return
    const v = viewById.get(row.id)
    const local = localSeen.has(row.id)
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
      seen: v || local ? 1 : 0,
      impressions: local ? 1 : Number(v?.impressions) || 0,
      lastSeenAt: local ? q.cutoff : v?.lastSeenAt ? new Date(v.lastSeenAt).getTime() : 0,
      weight: 0,
    })
  }

  for (const r of freshRows) add(r)
  for (const r of hotRows) add(r)
  for (const r of randomRows) add(r)
  /**
   * 复习池 / 关注池 / 权重加成 / 会话快照只存了 id —— 合成一次 `inArray` 查（不要 N+1）；
   * `add()` 里照样过 `hasContent` / 分类硬过滤。
   */
  const extraIds = [
    ...new Set([
      ...dueRows.map((r) => r.articleId),
      ...followeeRecentRows.map((r) => r.articleId),
      ...Object.keys(q.weightBoosts ?? {}),
      ...(q.forceIds ?? []),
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
  /** 体验分权重基数：参与人数 + 仅在未刷到 / 未参与时生效的推荐权重加成 */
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
 * 生成**整条**会话队列：每 10 条按 `QUOTA_PLAN` 的槽位配额抽取，槽位内是
 * `体验分 + T × Gumbel` 的加权随机（无放回）。同一个 seed 整轮可复现。
 *
 * 槽位：
 *   · new     未参与 + 未曝光
 *   · recycle 未参与 + 已曝光（按曝光疲劳冷却）
 *   · review  已参与（被超越 / 到期 / 距上次参与最久优先）
 *   · explore 未参与的低曝光长尾（不按参与人数硬排）
 *   · time    标签命中当前时段偏好的候选（任意关系）
 *
 * ⚠️ 某池不够时由其它池按 `FALLBACK_ORDER` 补齐；每轮仍走满 10 个槽位；
 *    候选全部取完后结束。槽位标签记录在返回项的 `slot` 上（只给调试/单测看）。
 */
export function orderPlaylist(
  cands: Candidate[],
  userId: number,
  seed: string,
  tag?: string,
  profile: PlaylistProfile = DEFAULT_PROFILE,
  now: number = Date.now(),
): OrderedCandidate[] {
  const at = new Date(now)
  const buckets: Record<QuotaBucket, Candidate[]> = {
    new: [],
    time: [],
    recycle: [],
    review: [],
    explore: [],
  }
  for (const c of cands) {
    if (c.participated === 1) {
      buckets.review.push(c)
    } else {
      if ((c.seen ?? 0) === 0) buckets.new.push(c)
      else buckets.recycle.push(c)
      buckets.explore.push(c)
    }
    if (matchesTimeTags(c, at)) buckets.time.push(c)
  }

  const scoreOf = (bucket: QuotaBucket, c: Candidate): number => {
    if (bucket === 'explore') return exploreUtility(c, profile, tag, now)
    if (bucket === 'review' || (bucket === 'time' && c.participated === 1)) {
      return reviewUtility(c, profile, tag, now)
    }
    return candidateUtility(c, profile, tag, now)
  }
  const ranked: Record<QuotaBucket, Candidate[]> = {
    new: [],
    time: [],
    recycle: [],
    review: [],
    explore: [],
  }
  const bucketsInOrder: readonly QuotaBucket[] = ['new', 'time', 'recycle', 'review', 'explore']
  for (const bucket of bucketsInOrder) {
    ranked[bucket] = buckets[bucket]
      .slice()
      .sort(
        (a, b) =>
          scoreOf(bucket, b) +
          SAMPLE_TEMPERATURE * gumbelNoise(userId, b.articleId, seed) -
          (scoreOf(bucket, a) + SAMPLE_TEMPERATURE * gumbelNoise(userId, a.articleId, seed)),
      )
  }

  const taken = new Set<string>()
  const take = (bucket: QuotaBucket): Candidate | undefined => {
    const pool = ranked[bucket]
    while (pool.length > 0 && taken.has(pool[0]!.articleId)) pool.shift()
    const picked = pool.shift()
    if (picked) taken.add(picked.articleId)
    return picked
  }
  const FALLBACK_ORDER: readonly QuotaBucket[] = ['new', 'recycle', 'review', 'time', 'explore']

  const out: OrderedCandidate[] = []
  while (out.length < cands.length) {
    let progressed = false
    for (const slot of QUOTA_PLAN) {
      if (out.length >= cands.length) break
      let picked = take(slot)
      if (!picked) {
        for (const fallback of FALLBACK_ORDER) {
          picked = take(fallback)
          if (picked) break
        }
      }
      if (!picked) continue
      out.push({ ...picked, slot })
      progressed = true
    }
    if (!progressed) break
  }
  return out
}

/**
 * 推荐的个人画像：英语水平（users.level）+ 各难度档历史完播率 + 主标签偏好（article_events）。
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
    .select({
      difficulty: articles.difficulty,
      tags: articles.tags,
      kind: articleEvents.kind,
      n: sql<number>`COUNT(*)`,
    })
    .from(articleEvents)
    .innerJoin(articles, eq(articles.id, articleEvents.articleId))
    .where(
      and(
        eq(articleEvents.userId, userId),
        inArray(articleEvents.kind, ['play', 'complete']),
        lte(articleEvents.at, new Date(cutoff)),
      ),
    )
    .groupBy(articles.id, articles.difficulty, articles.tags, articleEvents.kind)

  const tally: Array<{ play: number; complete: number } | null> = Array.from({ length: 6 }, () => null)
  const tagTally = new Map<string, { play: number; complete: number }>()
  for (const r of rows) {
    const n = Number(r.n) || 0
    const rank = rankOf(r.difficulty)
    if (rank !== null) {
      let t = tally[rank]
      if (!t) {
        t = { play: 0, complete: 0 }
        tally[rank] = t
      }
      if (r.kind === 'play') t.play += n
      else if (r.kind === 'complete') t.complete += n
    }
    /** 主标签偏好：与 `tagAffinityScore` 一致，只看 tags[0] */
    const primary = normalizeTags(r.tags)[0]
    if (primary) {
      let t = tagTally.get(primary)
      if (!t) {
        t = { play: 0, complete: 0 }
        tagTally.set(primary, t)
      }
      if (r.kind === 'play') t.play += n
      else if (r.kind === 'complete') t.complete += n
    }
  }

  const completionByRank = tally.map((t) => {
    if (!t || t.play <= 0) return null
    const complete = Math.min(t.complete, t.play)
    /** 平滑到中性 50%：1 次样本不至于给 1.0 / 0.0 的极端值 */
    return (complete + NEUTRAL_COMPLETION * COMPLETION_PRIOR_PLAYS) / (t.play + COMPLETION_PRIOR_PLAYS)
  })
  const tagAffinity: Record<string, number> = {}
  for (const [tagName, t] of tagTally) {
    if (t.play <= 0) continue
    const complete = Math.min(t.complete, t.play)
    tagAffinity[tagName] = (complete + NEUTRAL_COMPLETION * COMPLETION_PRIOR_PLAYS) / (t.play + COMPLETION_PRIOR_PLAYS)
  }
  return { levelRank, completionByRank, tagAffinity }
}

/** 服务端兜底随机 seed（不再按当天日期固定：匿名/缺省调用也要每次有新队列） */
export function newPlaylistSeed(): string {
  return randomUUID()
}

/**
 * 会话快照读：同一个 seed + 分类在 24h 内返回首屏排好的整轮顺序。
 * 读失败 / 过期 / 分类不匹配都返回 null（调用方会重算并覆盖）。
 */
async function loadPlaylistSession(seed: string, tag: string): Promise<string[] | null> {
  try {
    const [row] = await db
      .select({ articleIds: playlistSessions.articleIds, createdAt: playlistSessions.createdAt })
      .from(playlistSessions)
      .where(and(eq(playlistSessions.seed, seed), eq(playlistSessions.tag, tag)))
      .limit(1)
    if (!row) return null
    if (Date.now() - new Date(row.createdAt).getTime() > PLAYLIST_SESSION_TTL_MS) return null
    return Array.isArray(row.articleIds) ? row.articleIds.filter((id) => typeof id === 'string') : null
  } catch {
    /* 快照不可用不阻塞推荐：退化成按当前状态重算 */
    return null
  }
}

/**
 * 会话快照写：首屏算完队列后落库；顺手清掉超过 24h 的旧快照。
 * 写失败可以接受（后续页会重算），只是失去本轮翻页稳定性。
 */
async function savePlaylistSession(seed: string, tag: string, articleIds: string[]): Promise<void> {
  try {
    await db
      .delete(playlistSessions)
      .where(lt(playlistSessions.createdAt, new Date(Date.now() - PLAYLIST_SESSION_TTL_MS)))
    await db
      .insert(playlistSessions)
      .values({ seed, tag, articleIds })
      .onDuplicateKeyUpdate({ set: { tag, articleIds, createdAt: new Date() } })
  } catch {
    /* 快照写失败不阻塞推荐 */
  }
}

/** 主入口 */
export async function buildPlaylist(q: PlaylistQuery): Promise<PlaylistResult> {
  const limit = Math.min(30, Math.max(1, q.limit ?? PLAYLIST_BATCH))
  const decoded = decodeCursor(q.cursor)
  const { offset, cutoff } = decoded
  /** 缺省 seed：先用 cursor 里的（跨午夜/未回传 seed 也能续页），否则服务端随机生成 */
  const seed = q.seed || decoded.seed || newPlaylistSeed()
  const tagKey = q.tag ?? ''
  /** 无范围限制的默认推荐流才读取权重加成（分类等限定范围不加成） */
  const weightBoosts = q.tag ? {} : await loadActiveWeightBoosts(new Date(cutoff))

  /**
   * ⭐ 会话快照：首屏（或已有快照）拿到整轮有序 id，后续页按同一顺序切片。
   *    ⚠️ 不能每次翻页用实时状态重排：本轮曝光 / 参与 / 实时名次会让 offset 漂移。
   *    下一轮（新 seed）才读取这些变化。
   */
  let orderedIds = await loadPlaylistSession(seed, tagKey)
  const cands = await recallCandidates({
    userId: q.userId,
    tag: q.tag,
    cutoff,
    weightBoosts,
    seenIds: q.seenIds,
    forceIds: orderedIds ?? undefined,
  })
  let ordered: Array<Candidate | OrderedCandidate>
  if (orderedIds) {
    const byId = new Map(cands.map((c) => [c.articleId, c]))
    ordered = orderedIds.map((id) => byId.get(id)).filter((c): c is Candidate => !!c)
  } else {
    const profile = await loadPlaylistProfile(q.userId, cutoff)
    const computed = orderPlaylist(cands, q.userId, seed, q.tag, profile, cutoff)
    /** 指定句：置顶且不移位（用户点进来就是要看这首） */
    if (q.lockId) {
      const idx = computed.findIndex((c) => c.articleId === q.lockId)
      if (idx > 0) computed.unshift(computed.splice(idx, 1)[0]!)
    }
    ordered = computed
    orderedIds = computed.map((c) => c.articleId)
    await savePlaylistSession(seed, tagKey, orderedIds)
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
    seed,
    cursor: encodeCursor(nextOffset, cutoff, seed),
    nextCursor: nextOffset < ordered.length ? encodeCursor(nextOffset, cutoff, seed) : null,
    total: ordered.length,
  }
}
