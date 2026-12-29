import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defaultHook } from '../openapi'
import {
  PublicProfileResponseSchema,
  SubmissionAudioResponseSchema,
  errorResponse,
} from '../openapi/schemas'
import { eq } from 'drizzle-orm'
import { SUBMISSION_ID_LENGTH } from '@jushuo/shared'

import { db } from '../db'
import { submissions, users } from '../db/schema'
import { playbackRefOf } from '../services/recording'
import { describe } from '../services/submission-view'
import { getTotalConquered } from '../services/conquest'
import { readCookies } from '../services/cookies'
import { readPoints } from '../services/points'
import { readStreakView } from '../services/streak'
import { readFollowCounts, readIsFollowing } from '../services/follows'
import { lastSevenDays, readLevelStats, readWeeklyPoints } from '../services/profile-stats'
import { today as todayKey } from '@jushuo/shared'
import { viewerIsOwner } from '../services/viewer'
import type { Variables } from '../middleware/auth'

/** 提交 id 的形状 —— 从唯一的长度常量拼，不写死 {16} */
const RE_SUBMISSION_ID = new RegExp('^[0-9a-f]{' + SUBMISSION_ID_LENGTH + '}$')

/**
 * ⚠️ 这里必须带上 Variables 类型：Hono 的 c.get 需要它（否则 TS2769）。
 */
/** ⭐⭐ 公开页面两条路由 —— 分别挂在 /api/challenge 与 /api/profile。
 * ⚠️ 只给公开数据：「我的」那部分走 /api/user/* 下的鉴权接口，端侧按 id 融合。
 */
export const challengeRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

export const profileRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/**
 * ⭐ 单取一段录音的可播地址 —— **只有本人**（录音默认不公开，用户 2026-12-09 纠正）。
 *
 * ⚠️ 为什么单独一个端点：「我的挑战」列表是**按需**取地址的 ——
 *    地址单独授权、会过期，几十条一次性全取等于让「打开列表」变成一次批量探测；
 *    而它又不需要整个结果包（列表已经有成绩了）。
 *    结果页反过来：它拿的是 /:sid 里那一份，不用再调这里。
 *
 * ⚠️⚠️ **录音默认不公开**（用户 2026-12-09 纠正）：
 *    · **本人**（Bearer / 网关 openid 与拥有者一致）始终能取；
 *    · 别人**一律 403 `VOICE_PRIVATE`**（分享语音开关暂不做 —— 用户 2026-12-09「暂时先不处理」）。
 *    这不是"界面不显示按钮"：直接拿 sid 来调也拿不到音频。
 */
const challengeAudioRoute = createRoute({
  method: 'get',
  path: '/:sid/audio',
  tags: ['挑战结果'],
  summary: '单取一段录音的可播地址',
  request: { params: z.object({ sid: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: SubmissionAudioResponseSchema } },
      description: '成功',
    },
    403: errorResponse('这段语音没有公开（只有本人能听）'),
    404: errorResponse('这条挑战不存在'),
  },
})

challengeRoutes.openapi(challengeAudioRoute, async (c) => {
  const sid = c.req.param('sid')
  // ⚠️ 先按形状挡一道：不是 SUBMISSION_ID_LENGTH 位十六进制就不是提交 id，别去查库
  if (!RE_SUBMISSION_ID.test(sid)) {
    return c.json({ ok: false, error: '录音不存在' }, 404)
  }

  const [row] = await db
    .select({
      audioKey: submissions.audioKey,
      ownerOpenid: users.openid,
    })
    .from(submissions)
    .leftJoin(users, eq(users.id, submissions.userId))
    .where(eq(submissions.id, sid))
    .limit(1)
  if (!row?.audioKey) return c.json({ ok: false, error: '录音不存在' }, 404)

  if (!viewerIsOwner(c, row.ownerOpenid)) {
    return c.json(
      { ok: false as const, error: '这段语音没有公开', code: 'VOICE_PRIVATE' },
      403,
    )
  }

  return c.json({ ok: true, data: { audio: await playbackRefOf(sid, row.audioKey) } }, 200)
})

/**
 * ⭐⭐ 「个人主页」—— 按**用户 id** 取一份，公开读（2026-12-25 重做成 performance 主页）。
 *
 * 内容对所有人都一样；只有三样跟着「看的人」变：`isSelf`、`isFollowing`、`weekly.viewer`。
 * `/api/profile/*` 挂 optionalAuth（已加入才有 viewerId，匿名 = 0），所以：
 *   · 匿名 / 看自己 → weekly.viewer=null（端侧不画「你」那条线）；
 *   · 已加入的访客 → 多给**自己的** 7 日积分；不泄漏别人的。
 * ⚠️ 页面展示经验 / 饼干 / 连战三张统计卡（与用户面板一致，2026-12-29 用户定）：
 *    饼干可用余额随卡片公开；能量 / 挑战回合 / 加入时间仍不属于这张对外名片。
 *    个人简介 `bio` 在响应里（页面最尾部按非空显示），不是私有字段。
 * ⚠️ 被禁用的账号一律 404（不是 403）：不该告诉陌生人「这里有个人被封了」。
 */
const publicProfileRoute = createRoute({
  method: 'get',
  path: '/:id',
  tags: ['个人主页'],
  summary: '单人主页（公开）',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: PublicProfileResponseSchema } },
      description: '成功',
    },
    404: errorResponse('这个主页不存在'),
  },
})

profileRoutes.openapi(publicProfileRoute, async (c) => {
  const id = Number(c.req.param('id'))
  // ⚠️ 先按形状挡一道：不是正整数就别去查库
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ ok: false, error: '这个主页不存在' }, 404)
  }

  const [u] = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1)
  if (!u || u.status !== 'normal') {
    return c.json({ ok: false, error: '这个主页不存在' }, 404)
  }

  /**
   * ⚠️ 与 /api/user/me 是**同一批事实、同一个算法**，否则同一个人在两个页面两个数：
   *    · 连续天数取**现算的视图**（不是 users.streak_days 那一列 —— 它要等下一次
   *      提交才会变小，拿它显示会出现「主页说连续 9 天、其实早就断了」）
   * ⚠️ 积分 / 等级统计 / 周表现都是**现算**，不往 users 上加缓存列（第二份真相）。
   */
  const viewerId = c.get('userId') || 0
  const isSelf = viewerId === u.id
  const day = todayKey()
  const [conqueredCount, points, cookies, streak, followCounts, ownerWeek, levelStats] = await Promise.all([
    getTotalConquered(u.id),
    readPoints(u.id),
    readCookies(u.id),
    readStreakView(u.id),
    readFollowCounts(u.id),
    readWeeklyPoints(u.id, day),
    readLevelStats(u.id),
  ])
  const isFollowing = await readIsFollowing(viewerId, u.id)
  /** 「你」只在已加入且不是本人时才有；匿名 / 看自己时 null（不是 [0,…]）。 */
  const viewerWeek = !isSelf && viewerId > 0 ? await readWeeklyPoints(viewerId, day) : null

  return c.json({
    ok: true,
    data: {
      id: u.id,
      nickname: u.nickname,
      avatarUrl: u.avatarUrl,
      bio: u.bio,
      streakDays: streak.streakDays,
      conqueredCount,
      points,
      cookies,
      followingCount: followCounts.followingCount,
      followerCount: followCounts.followerCount,
      isFollowing,
      isSelf,
      weekly: {
        days: lastSevenDays(day),
        owner: ownerWeek,
        viewer: viewerWeek,
      },
      levelStats,
    },
  }, 200)
})
