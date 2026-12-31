import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { and, desc, eq, lt, or, sql } from 'drizzle-orm'
import { db } from '../db'
import { articles, energyLedger, participationLikes, participations, submissions, users } from '../db/schema'
import { env } from '../env'
import { loadArticleRefText } from '../services/content'
import { getArenaStatsBatch, getRank } from '../services/leaderboard'
import { clampLimit, clampOffset } from '../services/article-list'
import { buildMeView } from '../services/me-view'
import {
  participationRecordOf,
  setParticipationRecordingVisibility,
  toParticipationRecord,
} from '../services/participations'
import { readEnergyState } from '../services/energy'
import { grantAdEnergy } from '../services/ad-energy'
import { recordAdError } from '../services/ad-events'
import { exchangeCookiesForEnergy, readCookieLedger } from '../services/cookies'
import { readPointLedger } from '../services/points'
import { readWordStats } from '../services/word-stats'
import { readStreakRecord } from '../services/streak-record'
import { makeUpStreak } from '../services/makeup'
import { repairStreak } from '../services/repair'
import { readStreakView } from '../services/streak'
import {
  AD_ENERGY_REWARD,
  AD_ERROR_STAGES,
  ENERGY_DAILY_FLOOR,
  ENERGY_PER_CHALLENGE,
  plainWordsOf,
} from '@jushuo/shared'
import type {
  ParticipationSubmissionItem,
  ParticipationSubmissionsResponse,
  EnergyLedgerItem,
  ScoreParts,
} from '@jushuo/shared'
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  ParticipationSubmissionsResponseSchema,
  EnergyResponseSchema,
  errorResponse,
  MeResponseSchema,
  ParticipationRecordListSchema,
  ParticipationRecordResponseSchema,
  ProfileUpdateResponseSchema,
  StreakRecordResponseSchema,
  MakeupResponseSchema,
  RepairResponseSchema,
  ExchangeResponseSchema,
  CookiesResponseSchema,
  PointsResponseSchema,
  WordStatsResponseSchema,
  AdEnergyResponseSchema,
  AdEventReportResponseSchema,
  RecordingVisibilityResponseSchema,
} from '../openapi/schemas'

/**
 * 审核账号昵称写入（`users.nickname` 的唯一写入方仍在 routes/user.ts）。
 * ⚠️ 只给 `/api/auth/review-login` 在幂等补资料时调用，不改变普通资料保存路径。
 */
export async function setReviewNickname(userId: number, nickname: string): Promise<void> {
  await db.update(users).set({ nickname }).where(eq(users.id, userId))
}

export const userRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/** 我的参与列表每页条数 / 单次上限（按最近参与倒序） */
const PARTICIPATIONS_PAGE_SIZE = 20
const PARTICIPATIONS_MAX_LIMIT = 50

/**
 * ⭐ 「我的跟读 / 参与场次」—— 这个用户的参与记录（一句一行），按最近参与倒序。
 *
 * ⚠️ 数据源是 participations + 被采纳的 submission（快照 / 分数 / 逐词 / 录音）。
 * ⚠️ **分页返回**（`limit` 默认 20、上限 50；`offset` 默认 0）并带 `total`：
 *    用户读了几百句时端侧按需续页，不能一次把全部行和词表快照都拉回来。
 */
const participationsRoute = createRoute({
  method: 'get',
  path: '/participations',
  tags: ['我的'],
  summary: '我参与过的场次（一句一行 = 一个竞技场）',
  security: [{ userToken: [] }],
  request: {
    query: z.object({
      limit: z.string().optional(),
      offset: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationRecordListSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(participationsRoute, async (c) => {
  const userId = c.get('userId')
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, PARTICIPATIONS_PAGE_SIZE, PARTICIPATIONS_MAX_LIMIT)
  const offset = clampOffset(q.offset)

  /**
   * ⭐ 直接读**参与记录**（一人一行）—— 不再对 submissions 做 GROUP BY：
   *    attempts / best / worst / last_at 全都是写入时算好的，
   *    而且它们与榜单**同源**（见 services/participations.ts）。
   * ⚠️ 排序键 last_at 与索引 participations_user_time_idx 同序。
   */
  const rows = await db
    .select({
      /** ⭐ 记录里要带上"这是谁"（分享回流按它回查昵称头像） */
      userId: participations.userId,
      articleId: participations.articleId,
      attempts: participations.attempts,
      best: participations.bestScore,
      worst: participations.worstScore,
      lastAt: participations.lastAt,
      reachedAt: participations.reachedAt,
      likeCount: sql<number>`(select count(*) from ${participationLikes} where ${participationLikes.participationId} = ${participations.id})`,
        /**
        * ⭐⭐⭐ **两个快照列**（用户 2026-09 定）：
        *    · `words` —— 词表（含标点，**端侧拼出原文**）+ 逐词音标/释义/技巧；
        *    · `links` —— 词间连读标注。
        * ⚠️ 原来还有一个 `text` 快照列，**已删**：原文是 `words[].text` 的派生值，
        *    再存一份就是第二份真相（还闹出过"空数组 ⇒ 词数显示 0"的 bug）。
        * ⚠️ 有了它们，历史才自足：句子没上线 / 内容改过，列表照样显示当时那一份。
        */
        words: participations.words,
        links: participations.links,
        /**
        * ⚠️ 只用于**快照为空时**的兜底原文（内容缺口：3 篇的 articles.words 是空的）。
        *    正常行用不到它 —— 端侧自己从 words 拼（见 toParticipationRecord）。
        */
        articleText: articles.text,
        theme: articles.theme,
        /** ⭐ 这一行的地址（派生值）—— 记录自带它，端侧才能直接分享/跳转 */
        id: participations.id,
        /** ⭐ 这一句累计赚到的饼干（这条参与下已出分 submissions 的 cookies_earned 之和） */
        cookies: participations.cookies,
        /**
         * ⭐ 被采纳那一份的五维明细 / 录音时长 —— 参与列表的卡片要画四根维度条 + 时长。
         * ⚠️ 与单条参与记录（`participationRecordOf`）同源，都是这三列。
         */
        scoreParts: participations.scoreParts,
        audioUrl: participations.audioUrl,
        audioDurationMs: participations.audioDurationMs,
        /**
         * ⭐ 被采纳那份的四维 —— 卡片上那四根条（准确/流利/标准/完整）。
         * ⚠️ 它只在 submissions 上（参与行不冗余存）；按 best_submission_id 一条 join 取回。
         */
        bestDimensions: submissions.dimensions,
        /** ⭐ 被采纳那份提交的 id（端侧 recording-player 按它取音） */
        bestSubmissionId: participations.bestSubmissionId,
        /** ⭐ 被采纳那份的逐词分（端侧卡片要给句子逐词上色） */
        bestWordScores: submissions.wordScores,
        /** ⭐ 录音时长（毫秒）—— 本地存储没有 audio_url，时长要单独给 */
        bestDurationMs: participations.audioDurationMs,
        /** ⭐ 这条参与的「允许别人收听」开关 */
        showRecording: participations.showRecording,
    })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .innerJoin(submissions, eq(submissions.id, participations.bestSubmissionId))
    .where(eq(participations.userId, userId))
    .orderBy(desc(participations.lastAt), desc(participations.id))
    .limit(limit)
    .offset(offset)

  const [countRow] = await db
    .select({ total: sql<number>`COUNT(*)` })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .innerJoin(submissions, eq(submissions.id, participations.bestSubmissionId))
    .where(eq(participations.userId, userId))
  const total = Number(countRow?.total) || 0

  /**
   * ⚠️ 映射走 services/participations.ts 的 `toParticipationRecord` ——
   *    与单取接口 `GET /api/user/participation/{articleId}` **共用同一份口径**
   *    （原文/词数取快照、名次跨用户现算），两处各写一遍迟早自相矛盾。
   */
  const items = await Promise.all(
    rows.map(async (r) => toParticipationRecord(r, await getRank(r.articleId, userId))),
  )

  return c.json({ ok: true, data: { items, total } }, 200)
})

/**
 * ⭐⭐ **我在这条句子上的参与记录**（`GET /api/user/participation/{articleId}`）。
 *
 * ⚠️ 与上面的「参与场次」列表是**同一个事实的单取形式**：列表给全部、这条给一条。
 *    形状完全一样（ParticipationRecord），**没参与过时 data 为 null**
 *    （不是 404、更不是一条全 0 的假记录 —— 0 分是合法成绩）。
 *
 * ⚠️ 鉴权前缀 `/api/user/*` ⇒ 只有本人能读自己的记录；articleId 只是个筛选键，
 *    不会因此看到别人的数据（见 routes/participation-scope.test.ts）。
 */
const participationRoute = createRoute({
  method: 'get',
  path: '/participation/{articleId}',
  tags: ['我的'],
  summary: '我在这条句子上的参与记录（没参与过为 null）',
  security: [{ userToken: [] }],
  request: { params: z.object({ articleId: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationRecordResponseSchema } },
      description: '成功（data 为 null = 我还没挑战过这一句）',
    },
  },
})

userRoutes.openapi(participationRoute, async (c) => {
  const userId = c.get('userId')
  const articleId = c.req.param('articleId')
  return c.json({ ok: true, data: await participationRecordOf(userId, articleId) }, 200)
})

/**
 * ⭐⭐ **我在这条句子上的逐次成绩**（`GET /api/user/participation/{articleId}/submissions`）。
 *
 * 用途：**「最佳战绩」页**那段「累计挑战 N 次，最高得分从第 X 次挑战中产生」+ 逐次成绩卡
 *      （每张卡要这一把的四个分项画环）。
 *
 * ⚠️ **只回 `scored`**（2026-12-11 用户定）：失败的行没有结论、不进任何展示，
 *    而且它们只保留约 1 小时（sweep 清掉）—— 把它们列进来只会让"累计挑战 N 次"对不上卡片数。
 * ⚠️ `seq` 按**有分列表**现算（最新在前 ⇒ 最后一行 = 第 1 次），不存列：
 *    存了就要维护分配器 / 唯一索引 / 重编号，而它只是显示位置。
 * ⚠️ 名次与参与人数复用 `getRank` / `getArenaStatsBatch`（与榜单同一处实现）——
 *    端侧算不出"跨用户的名次"，自己写一套 SQL 迟早和榜单对不上。
 */
const participationSubmissionsRoute = createRoute({
  method: 'get',
  path: '/participation/{articleId}/submissions',
  tags: ['我的'],
  summary: '我在某一句上的逐次成绩（只含有分的那些）',
  security: [{ userToken: [] }],
  request: { params: z.object({ articleId: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationSubmissionsResponseSchema } },
      description: '成功（没参与过就是空数组）',
    },
  },
})

/** 逐次成绩列表的映射入参（DB 原始行；纯函数用，便于单测） */
export interface HistoryRow {
  submissionId: string
  score: string | number | null
  scoreParts: string | null
  createdAt: Date
  scheduleDate: string | null
  audioKey: string | null
}

/**
 * 逐次成绩行 → 对外形状（**纯函数**：`seq` / 分数 / parts 的口径只在这里）。
 *
 * @param rows 已按"最新在前"排好、且**只有 scored** 的行
 */
export function historyItemsOf(rows: HistoryRow[]): ParticipationSubmissionItem[] {
  return rows.map((r, i) => ({
    submissionId: r.submissionId,
    status: 'scored' as const,
    /**
     * ⚠️ score 是 DECIMAL，drizzle 读回字符串 ⇒ 一律转数字（'78.3' > 9 的坑见
     *    services/submission-view.ts 的说明）。null 保持 null（**不 Number(null)**）。
     */
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    seq: rows.length - i,
    createdAt: r.createdAt.toISOString(),
    scheduleDate: r.scheduleDate ?? null,
    hasAudio: !!r.audioKey,
    parts: parseScoreParts(r.scoreParts),
  }))
}

/** 解析落库的四个分项；坏 JSON / 空 ⇒ null（端侧画空环，不补 0） */
function parseScoreParts(text: string | null | undefined): ScoreParts | null {
  if (!text) return null
  try {
    const parts = JSON.parse(text) as ScoreParts | null
    return parts && typeof parts === 'object' ? parts : null
  } catch {
    return null
  }
}

userRoutes.openapi(participationSubmissionsRoute, async (c) => {
  const userId = c.get('userId')
  const articleId = c.req.param('articleId')

  const rows = await db
    .select({
      submissionId: submissions.id,
      score: submissions.score,
      scoreParts: submissions.scoreParts,
      createdAt: submissions.createdAt,
      scheduleDate: submissions.scheduleDate,
      audioKey: submissions.audioKey,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, userId),
        eq(submissions.articleId, articleId),
        /** ⚠️ 只数有结论的；`scoring` 还没定，列进来会给列表开洞 */
        eq(submissions.status, 'scored'),
      ),
    )
    /** 同一毫秒按 id 兜底 —— 与 attemptNoOf 的排序口径一致 */
    .orderBy(desc(submissions.createdAt), desc(submissions.id))

  const items = historyItemsOf(rows)
  const [stats, rankInfo] = await Promise.all([
    getArenaStatsBatch([articleId], userId).then((m) => m.get(articleId)),
    /** ⚠️ getRank 对"没参与过"的人回 rank=0 ⇒ 统一成 null（0 会被读成"第 0 名"） */
    getRank(articleId, userId).then((r) => (r.rank > 0 ? r.rank : null)),
  ])

  const scored = items.map((i) => i.score).filter((s): s is number => typeof s === 'number')
  const data: ParticipationSubmissionsResponse = {
    items,
    /** 0 分是合法成绩 ⇒ 只滤 null，不能 `Number` 成 0 */
    bestScore: scored.length === 0 ? null : Math.max(...scored),
    attempts: items.length,
    rank: rankInfo,
    participantCount: stats?.participantCount ?? 0,
    lowestScore: stats?.lowestScore ?? null,
  }
  return c.json({ ok: true, data }, 200)
})

/** 个人主页：Streak（含解冻卡）/ 能量 / 三个成长值 / 战绩计数 */
const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['我的'],
  summary: '我是谁（昵称/头像/累计数/连战/能量）',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: MeResponseSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(meRoute, async (c) => {
  const user = c.get('user')

  /**
   * ⚠️⚠️ 能走到这里就说明**已经注册过**：`/api/user/*` 上的 authMiddleware
   *    只按 openid **查**行（不再建行），查不到直接 403 `NOT_REGISTERED`。
   *    ⇒ 这个接口不再是「打开小程序就顺带建号」的落点（那件事 2026-09 取消）。
   *    构造逻辑抽在 services/me-view.ts，与 `POST /api/auth/register` 共用。
   */
  return c.json({ ok: true, data: await buildMeView(user) }, 200)
})

/**
 * ⭐ **设置这一句的被采纳录音是否允许别人在榜单收听**（PRD §7.17）。
 *
 * 按参与记录（用户 × 句子）保存，默认开启；只影响榜单点听，带语音分享回流不受影响。
 * 实际写表在 services/participations.ts（该表的唯一写入域），这里只做鉴权与参数校验。
 */
const recordingVisibilityRoute = createRoute({
  method: 'post',
  path: '/participation/{articleId}/recording-visibility',
  tags: ['我的'],
  summary: '设置本句被采纳录音是否允许别人在榜单收听',
  security: [{ userToken: [] }],
  request: {
    params: z.object({ articleId: z.string() }),
    body: {
      content: {
        'application/json': {
          schema: z.object({ showRecording: z.boolean() }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: RecordingVisibilityResponseSchema } },
      description: '成功（写入后的权威值）',
    },
    400: errorResponse('showRecording 必须是布尔值'),
    404: errorResponse('这一句还没有已确认的战绩'),
  },
})

userRoutes.openapi(recordingVisibilityRoute, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { showRecording?: unknown } | null
  if (typeof body?.showRecording !== 'boolean') {
    return c.json({ ok: false as const, error: 'showRecording 必须是布尔值' }, 400)
  }
  const found = await setParticipationRecordingVisibility(
    c.get('userId'),
    c.req.param('articleId'),
    body.showRecording,
  )
  if (!found) return c.json({ ok: false as const, error: '这一句还没有已确认的战绩' }, 404)
  return c.json({ ok: true as const, data: { showRecording: body.showRecording } }, 200)
})

/**
 * ⭐ 「连战记录」—— 一个月的日历：连战日 / 修复日 / 可修复的漏读日 + 整段修复方案。
 *
 * ⚠️ 日历从记录现算：连战日 = 已确认朗读 + 补签补回的天；修复日 = 整段修复补回的天
 *    （见 services/streak-record.ts 的说明）；修复方案由当前连战与历史覆盖日现算。
 * ⚠️ month 只接受 'YYYY-MM'，缺省 = 服务端的这个月；非法值直接按缺省处理
 *    （这是只读接口，报错没有意义，给用户一屏正常的内容更好）。
 */
const streakRecordRoute = createRoute({
  method: 'get',
  path: '/streak-record',
  tags: ['我的'],
  summary: '连战日历（一个月：哪天读了 / 哪天用卡补的）',
  security: [{ userToken: [] }],
  request: { query: z.object({ month: z.string().optional() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: StreakRecordResponseSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(streakRecordRoute, async (c) => {
  const userId = c.get('userId')
  const data = await readStreakRecord(userId, c.req.query('month'))
  return c.json({ ok: true, data }, 200)
})

/**
 * ⭐ 能量：余额 + 流水（me/energy 页）。
 *
 * ⚠️ 余额走 readEnergy() 而不是直接读 users.energy —— 它内部**先做每日补足**，
 *    所以端侧拿到的一定是「现在真正能用几点」，而不是昨天留下的旧值。
 *
 * ⚠️ 分页用**游标**（before = 上一条的 id）而不是 offset：
 *    流水只会往前长，offset 分页在「一边翻页一边有新记录」时会漏条/重条。
 * ⚠️ limit 不信任端侧：夹在 5–100。
 */
const energyRoute = createRoute({
  method: 'get',
  path: '/energy',
  tags: ['我的'],
  summary: '我的能量余额与流水（分页）',
  security: [{ userToken: [] }],
  request: { query: z.object({ limit: z.string().optional(), before: z.string().optional() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: EnergyResponseSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(energyRoute, async (c) => {
  const userId = c.get('userId')

  const limitRaw = Number(c.req.query('limit'))
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(5, Math.trunc(limitRaw))) : 30
  const beforeRaw = Number(c.req.query('before'))
  const before = Number.isFinite(beforeRaw) && beforeRaw > 0 ? Math.trunc(beforeRaw) : null

  const energy = await readEnergyState(userId)

  const rows = await db
    .select()
    .from(energyLedger)
    .where(before === null ? eq(energyLedger.userId, userId) : and(eq(energyLedger.userId, userId), lt(energyLedger.id, before)))
    .orderBy(desc(energyLedger.id))
    .limit(limit)

  const items: EnergyLedgerItem[] = rows.map((r) => ({
    id: r.id,
    delta: r.delta,
    reason: r.reason,
    refType: r.refType,
    refId: r.refId,
    createdAt: r.createdAt.toISOString(),
  }))

  return c.json({
    ok: true,
    data: {
      energy: energy.energy,
      /** ⭐ 无限能量包截止时间（ISO）—— 端侧据此显示 ♾️（截止 …） */
      energyInfiniteUntil: energy.infiniteUntil ? energy.infiniteUntil.toISOString() : null,
      perChallenge: ENERGY_PER_CHALLENGE,
      dailyFloor: ENERGY_DAILY_FLOOR,
      items,
      /** ⭐ 只有「刚好取满一页」时才可能还有下一页 —— 少取一条就说明到底了 */
      nextBefore: rows.length === limit ? (rows[rows.length - 1]?.id ?? null) : null,
    },
    }, 200)
})

/**
 * ⭐⭐ **补签** —— 断档之后花饼干把当前缺口填上。规格：prd §7.8。
 *
 * ⚠️ 它是**用户主动点的**，不会被任何自动流程调用。
 *
 * ⚠️ 补签补回的天计入连战，但今天还没读 —— 今天不读，今天就是新的缺口。
 *    客户端成功文案要说「今天再读一句，连战继续」，而不是「连战已恢复」。
 *
 * ⚠️ 失败有两种**完全不同**的原因，端侧要分开说：
 *    · 连战那边：今天已读 / 没断档 / 断太久（`too-long` ⇒ 说成"重新开始"，别说失败）
 *    · 饼干那边：`not-enough-cookies` ⇒ 带上 `shortfall`，指向"去获取饼干"
 */
/**
 * ⭐⭐ **吃饼干补充能量** —— **0.5 块换 1% 能量**（`COOKIES_PER_ENERGY`）。
 *
 * ⚠️ **一次换完**（把余额能换的都换掉），不接受数量：
 *    能量比饼干**更通用**（能读句子、也能补签），而饼干只有这一个用途 ⇒
 *    留着它没有任何好处，让用户填数量只是白加一步。
 *
 * ⚠️⚠️ `requestId` 由**客户端**生成（按一次按钮生成一个）——
 *    两个账本各用它挡重，连点 / 重试都不会换两次。
 *    没有它的话，双击一次按钮就会白扣一次饼干。
 */
/**
 * ⭐ **饼干页**（`GET /api/user/cookies`）—— 两个位置的余额 + 流水（分页）。
 *
 * ⚠️ 与能量页那份流水**同一套分页形状**（`?limit` / `?before`，游标是上一条的 id）——
 *    用户不该在两页看到两种翻页行为。
 */
const cookiesRoute = createRoute({
  method: 'get',
  path: '/cookies',
  tags: ['我的'],
  summary: '我的饼干：累计获得 / 可用 + 流水（分页）',
  security: [{ userToken: [] }],
  request: { query: z.object({ limit: z.string().optional(), before: z.string().optional() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: CookiesResponseSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(cookiesRoute, async (c) => {
  const userId = c.get('userId')
  // ⚠️ 与能量页同一套夹取：默认 30、最多 100、最少 5
  const limitRaw = Number(c.req.query('limit'))
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(5, Math.trunc(limitRaw))) : 30
  const beforeRaw = Number(c.req.query('before'))
  const before = Number.isFinite(beforeRaw) && beforeRaw > 0 ? Math.trunc(beforeRaw) : null

  return c.json({ ok: true, data: await readCookieLedger(userId, limit, before) }, 200)
})

/**
 * ⭐ **积分页**（`GET /api/user/points`）—— 当前积分总数 + 流水（游标分页，prd §7.6a）。
 *    与饼干流水同一套夹取（默认 30、最多 100、最少 5；before = 上一条的 id）。
 */
const pointsRoute = createRoute({
  method: 'get',
  path: '/points',
  tags: ['我的'],
  summary: '我的积分：总数 + 流水（分页）',
  security: [{ userToken: [] }],
  request: { query: z.object({ limit: z.string().optional(), before: z.string().optional() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: PointsResponseSchema } },
      description: '成功',
    },
  },
})

userRoutes.openapi(pointsRoute, async (c) => {
  const userId = c.get('userId')
  const limitRaw = Number(c.req.query('limit'))
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(5, Math.trunc(limitRaw))) : 30
  const beforeRaw = Number(c.req.query('before'))
  const before = Number.isFinite(beforeRaw) && beforeRaw > 0 ? Math.trunc(beforeRaw) : null

  return c.json({ ok: true, data: await readPointLedger(userId, limit, before) }, 200)
})

/**
 * ⭐ **单词统计**（`GET /api/user/word-stats`，prd §7.15）—— 所有已确认朗读里
 *    读过的语法词（`it's` 展开为 `it` + `is`）、累计次数、平均分。
 *    不分页（词量级与生词本列表相当）。
 */
const wordStatsRoute = createRoute({
  method: 'get',
  path: '/word-stats',
  tags: ['我的'],
  summary: '我读过的单词：累计次数与平均得分',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: WordStatsResponseSchema } },
      description: '成功（按平均分从低到高）',
    },
  },
})

userRoutes.openapi(wordStatsRoute, async (c) => {
  const userId = c.get('userId')
  return c.json({ ok: true, data: await readWordStats(userId) }, 200)
})

const exchangeRoute = createRoute({
  method: 'post',
  path: '/exchange',
  tags: ['我的'],
  summary: '吃饼干换能量（0.5 块 = 1%，一次补满）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({ requestId: z.string().min(8).max(64) }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ExchangeResponseSchema } },
      description: '成功（⚠️ `data.ok` 才是"换成了没有"）',
    },
  },
})

userRoutes.openapi(exchangeRoute, async (c) => {
  const userId = c.get('userId')
  const { requestId } = c.req.valid('json')
  // ⚠️ 换不成也返回 200（业务结果，不是请求错误）
  return c.json({ ok: true, data: await exchangeCookiesForEnergy(userId, requestId) }, 200)
})

/**
 * ⭐⭐ **看激励视频补能量** —— 按共享常量 `AD_ENERGY_REWARD` 补百分比（封顶
 *     `ENERGY_DAILY_FLOOR`；规格 prd §7.7；调研 docs/research/rewarded-ad-channel.md）。
 *
 * ⚠️ `requestId` 由**客户端按一次动作生成** —— 它就是 `energy_ledger` 的幂等键（`refType='ad'`），
 *    响应丢包后的重试、连点两下都只会**发一次**（重放回 `ok: true` + `energyGained: 0`，
 *    见 services/ad-energy.ts 的口径说明）。
 *
 * ⚠️ **不接受数量参数**：恢复多少由共享常量 `AD_ENERGY_REWARD` 决定（封顶 `ENERGY_DAILY_FLOOR`）——
 *    让端侧传等于让端侧定价，还多一处可能与承诺不符的地方。
 *
 * ⚠️ 我们**不做自己的日限**（2026-10 定）：能看几次由微信广告系统决定；
 *    服务端只有一个 5 秒最小间隔挡脚本。
 *
 * ⚠️ 与补签 / 兑换同一约定：**发不成也返回 200**（业务结果，不是请求错误）。
 */
const adEnergyRoute = createRoute({
  method: 'post',
  path: '/ad-energy',
  tags: ['我的'],
  summary: `看激励视频补能量（+${AD_ENERGY_REWARD}%，封顶 ${ENERGY_DAILY_FLOOR}%）`,
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({ requestId: z.string().min(8).max(64) }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: AdEnergyResponseSchema } },
      description:
        '成功（⚠️ `data.energyGained` 才是这次真发的量；`data.pending=true` 表示已受理、稍后自动补发并在到账后发站内通知）',
    },
  },
})

userRoutes.openapi(adEnergyRoute, async (c) => {
  const userId = c.get('userId')
  const { requestId } = c.req.valid('json')
  // ⚠️ 发不成也返回 200（业务结果，不是请求错误）
  return c.json({ ok: true, data: await grantAdEnergy(userId, requestId) }, 200)
})

/**
 * ⭐ **上报激励视频失败事件**（prd §7.7）—— 客户端按阶段 + 错误码上报，服务端分类落库。
 *
 * 分类口径在 shared `adErrorCategory`：1004（无合适广告）是正常波动；
 * 广告位审核 / 驳回 / 封禁 / 关闭、参数或单元无效、服务异常是故障。
 * 不要求客户端能修好什么，只是让我们能看见「失败到底长什么样」并在广告位出故障时发现。
 */
const adEventRoute = createRoute({
  method: 'post',
  path: '/ad-events',
  tags: ['我的'],
  summary: '上报激励视频失败事件（load / show / play / claim + 微信错误码）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            stage: z.enum(AD_ERROR_STAGES),
            errCode: z.number().int().positive().optional(),
            errMsg: z.string().max(255).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: AdEventReportResponseSchema } },
      description: '成功（服务端按错误码分类落库）',
    },
  },
})

userRoutes.openapi(adEventRoute, async (c) => {
  const userId = c.get('userId')
  const body = c.req.valid('json')
  const recorded = await recordAdError(userId, body)
  return c.json({ ok: true as const, data: { recorded } }, 200)
})

const makeupRoute = createRoute({
  method: 'post',
  path: '/makeup',
  tags: ['我的'],
  summary: '补签（100 饼干/天填当前断档）—— 一天只能补一次，最多补 3 天',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: MakeupResponseSchema } },
      description: '成功（⚠️ `data.ok` 才是"补成了没有"；补不成也走 200，靠 reason 区分）',
    },
  },
})

userRoutes.openapi(makeupRoute, async (c) => {
  const userId = c.get('userId')
  const r = await makeUpStreak(userId)
  /**
   * ⚠️ 补不成**也返回 200**，不返回 4xx：
   *    这不是"请求错了"，是一个正常的业务结果（今天读过了 / 断太久了 / 饼干不够），
   *    而 4xx 会让端侧的通用错误处理弹一句无用的"网络异常"。
   */
  return c.json({ ok: true, data: r }, 200)
})

/**
 * ⭐⭐ **整段修复** —— 补历史连续遗漏段，恢复当前连战（prd §7.8）。
 *
 * ⚠️ 修复没有单日选项：`dates` 必须恰好等于服务端当前算出的某个完整方案
 *    （`StreakRecordResponse.repairPlans[i].dates`）；只传部分日期 / 过期方案会被
 *    判 `invalid-plan`。价格由服务端按方案重算（200 饼干/天），不信端侧传价。
 */
const repairRoute = createRoute({
  method: 'post',
  path: '/repair',
  tags: ['我的'],
  summary: '整段修复（200 饼干/天，补齐历史遗漏段并恢复连战）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            dates: z.array(z.string()).min(1).max(400),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: RepairResponseSchema } },
      description: '成功（⚠️ `data.ok` 才是修成了没有；修不成也走 200，靠 reason 区分）',
    },
  },
})

userRoutes.openapi(repairRoute, async (c) => {
  const userId = c.get('userId')
  const { dates } = c.req.valid('json')
  return c.json({ ok: true, data: await repairStreak(userId, dates) }, 200)
})

/**
 * ⭐ 头像 / 昵称的**唯一写入口** —— 小程序「头像昵称填写能力」的落地处。
 *
 * ⚠️⚠️ 为什么昵称必须由用户提供、不能我们生成：
 *    榜单上显示的就是昵称。给它一个自动编号（「挑战者 8231」）等于
 *    让用户在一张全是编号的榜上找不到自己，也无从判断「这是我吗」。
 *    所以榜上那个名字必须是用户自己认领的。
 *
 * ⚠️ 头像是**可选**的：chooseAvatar 用户可以取消。
 *    没有头像时客户端画昵称首字（一个空圆圈传达不了任何信息）。
 *
 * ⚠️ 它**不是登录**，也不构成任何判断：账号（openid）是静默拿到的，
 *    而服务端在鉴权中间件里按 openid 取或建 users 那一行（见 middleware/auth.ts）。
 *    所以「有没有加入」与这里填不填名字**毫无关系**（见客户端 store 的 hasJoined）。
 *    昵称只决定**榜单上显示成什么**，头像则纯属装饰。
 */
const profileRoute = createRoute({
  method: 'post',
  path: '/profile',
  tags: ['我的'],
  summary: '保存我的资料（昵称/头像/性别/年龄/简介）',
  security: [{ userToken: [] }],
  request: {
    body: { content: { 'application/json': { schema: /** ⚠️ `nickname` **刻意不标必填**：标了之后空昵称会被框架先拦下，
             错误文案变成「nickname：Required」，而 handler 里那句
             「昵称不能为空（1–32 个字符）」才是给人看的（也才是原来的行为）。 */
        z.object({
          nickname: z.string().nullish(),
          avatarUrl: z.string().nullish(),
          gender: z.enum(['male', 'female']).nullish(),
          age: z.number().nullish(),
          bio: z.string().nullish(),
        }) } } },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ProfileUpdateResponseSchema } },
      description: '成功',
    },
    400: errorResponse('昵称不能为空（1–32 个字符）'),
  },
})

userRoutes.openapi(profileRoute, async (c) => {
  const userId = c.get('userId')
  const body = await c.req.json<{
    nickname?: string
    avatarUrl?: string
    gender?: string | null
    age?: number | string | null
    bio?: string | null
  }>()

  const nickname = normalizeNickname(body.nickname)
  if (!nickname) {
    return c.json({ ok: false, error: '昵称不能为空（1–32 个字符）' }, 400)
  }
  const avatarUrl = normalizeAvatarUrl(body.avatarUrl)

  /**
   * ⭐⭐ 三态语义：**键不存在 = 这次不改这一格；显式 null / 空串 = 清空；有值 = 设置**。
   *
   *    ⚠️ 不能把「没传」和「传了 null」当成一回事：
   *       前者是「这次不编辑这一格」，后者是用户明确要把它清掉。
   *       混在一起，编辑页就永远清不掉一个字段。
   *    ⚠️ 头像沿用旧规则：只有真的选了新头像才传 avatarUrl，没传就保持库里那张。
   */
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k)
  const patch: {
    nickname: string
    avatarUrl?: string
    gender?: 'male' | 'female' | null
    age?: number | null
    bio?: string | null
  } = { nickname }
  if (avatarUrl) patch.avatarUrl = avatarUrl
  if (has('gender')) patch.gender = normalizeGender(body.gender)
  if (has('age')) patch.age = normalizeAge(body.age)
  if (has('bio')) patch.bio = normalizeBio(body.bio)

  await db.update(users).set(patch).where(eq(users.id, userId))

  /**
   * ⚠️⚠️ 回**库里存着的**那一份，而不是把入参回显出去。
   *
   *    差别在"这次没传 avatarUrl"的时候：库里那张头像还在，
   *    回显 null 会让客户端以为"我没有头像了"，把界面上的头像抹掉。
   *    客户端拿这个返回值直接更新本地状态（见 store 的 applyProfilePatch），
   *    所以它必须是**更新之后的真相**，不是这次请求的输入。
   */
  const [row] = await db
    .select({
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      gender: users.gender,
      age: users.age,
      bio: users.bio,
    })
    .from(users)
    .where(eq(users.id, userId))

  return c.json({
    ok: true,
    data: {
      nickname: row?.nickname ?? nickname,
      avatarUrl: row?.avatarUrl ?? null,
      gender: (row?.gender ?? null) as 'male' | 'female' | null,
      age: row?.age ?? null,
      bio: row?.bio ?? null,
    },
  }, 200)
})

/**
 * 昵称净化：折叠空白、剥掉控制字符、限长。
 *
 * ⚠️ 为什么要剥控制字符：昵称会进榜单、进分享文案，**换行和零宽字符**
 *    会让它在界面上显示成空白或把行撑开 —— 而这一切在提交时完全看不出来。
 */
export function normalizeNickname(raw: string | undefined): string {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
}

/**
 * 头像地址只接受**本环境云存储的 fileID**。
 *
 * ⚠️⚠️ 不校验的后果不是「图片显示不出来」，而是用户可以把**任意 URL**
 *    存进 users.avatar_url —— 那会变成一张我们替别人托管的图
 *    （外部域名随时可能变成别的东西），而且榜单页会去请求它。
 *    这里只认 cloud://<本环境>.<桶>/<路径> 这一种形态，其余一律丢弃。
 */
export function normalizeAvatarUrl(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value.startsWith('cloud://')) return null
  const prefix = 'cloud://' + env.WX_CLOUD_ENV_ID + '.' + env.COS_BUCKET + '/'
  if (!env.WX_CLOUD_ENV_ID || !env.COS_BUCKET || !value.startsWith(prefix)) return null
  // 只允许头像目录 —— 免得有人把它当任意文件的分布器
  return value.slice(prefix.length).startsWith('avatars/') ? value : null
}

/**
 * 性别净化：只认 'male' / 'female'，其余（含未填、乱填）一律 null。
 * ⚠️ 不做「猜」——把 '男' / 'M' / '1' 映射过来，等于替用户改数据。
 */
export function normalizeGender(raw: unknown): 'male' | 'female' | null {
  return raw === 'male' || raw === 'female' ? raw : null
}

/**
 * 年龄净化：整数、6–120；空 / 非数字 / 越界一律 null。
 * ⚠️ 上限存在是因为 age 会进榜/进主页那类展示，一个 99999 摆上去就是脏数据。
 */
export function normalizeAge(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (!Number.isInteger(n) || n < 6 || n > 120) return null
  return n
}

/**
 * 简介净化：剥控制字符 / 折叠空白 / 限 200 字；空 → null。
 * ⚠️ 与昵称共用同一类风险：它会显示在界面上，换行和零宽字符会把排版搞乱。
 */
export function normalizeBio(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  return value || null
}
