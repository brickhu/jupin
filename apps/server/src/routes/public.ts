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
import { challengeStats } from '../services/submission'
import { readCookies } from '../services/cookies'
import { readPoints } from '../services/points'
import { readStreakView } from '../services/streak'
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
 * ⭐⭐ 「个人主页」—— 按**用户 id** 取一份，**不需要登录**。
 *
 * ⚠️⚠️ 它对**所有人**都长一样，包括我自己：一份数据、一套渲染。
 *    链接就是这一页的地址（/pages/profile/profile?u=<id>），
 *    转发出去谁打开看到的都是同一个人的主页 —— 不分「本人 / 访客」。
 *
 * ⚠️ 代价讲清楚：这一份是**公开数据**。加字段前先问一句
 *    「它值不值得给陌生人看」；账号状态 / openid 这些与主页无关的一律不给。
 *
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
   *    · 能量同样**先补足再读**（readEnergy，惰性 + 幂等）
   */
  /**
   * ⭐⭐ 「谁在看」只决定**哪些模块给**，不决定数据本身：
   *    · 成绩（连续天数 / 参与场次 / 挑战回合 / 成长值）→ 给所有人
   *    · 能量 / 解冻卡 → **只给本人**：那是账号余额，不是主页该给别人看的东西
   *      （所以对别人连读都不读，而不是「读了再藏起来」）
   */
  // ⚠️ 公开接口：只给公开成绩。能量 / 解冻卡是账号余额，走 /api/user/*（端侧融合）

  const [conqueredCount, stats, cookies, points, streak] = await Promise.all([
    getTotalConquered(u.id),
    challengeStats(u.id),
    readCookies(u.id),
    readPoints(u.id),
    readStreakView(u.id),
  ])

  return c.json({
    ok: true,
    data: {
      id: u.id,
      nickname: u.nickname,
      avatarUrl: u.avatarUrl,
      streakDays: streak.streakDays,
      conqueredCount,
      challengedRounds: stats.challengedRounds,
      cookies,
      points,
    },
  }, 200)
})
