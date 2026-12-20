import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  AverageLeaderboardResponseSchema,
  CookieLeaderboardResponseSchema,
  StreakLeaderboardResponseSchema,
} from '../openapi/site-leaderboard-schemas'
import { clampLimit } from '../services/article-list'
import {
  DEFAULT_SITE_LEADERBOARD_LIMIT,
  MAX_SITE_LEADERBOARD_LIMIT,
  topAverageLeaderboard,
  topCookieLeaderboard,
  topStreakLeaderboard,
} from '../services/site-rankings'

/**
 * ⭐ **全站排行榜**（`/api/leaderboards/*`，公开）—— 分类面板「全站排行榜」入口用的三张榜。
 *
 *   · `GET /api/leaderboards/streak`  —— 联战（连战）排行榜：当前连续天数降序；
 *   · `GET /api/leaderboards/average` —— 平均成绩排行榜：已确认参与记录的平均最佳成绩降序；
 *   · `GET /api/leaderboards/cookies` —— 实时饼干数量排行榜：当前可用饼干余额降序。
 *
 * ⚠️ 三条都是**公开**接口：不带身份、不带「我的」字段（页面只展示全站公开名次）。
 * ⚠️ 三条路径**分开**而不是 `?type=` 分发器：响应形状不同，拆开后各自 schema 才能
 *    与 shared 类型双向对齐（与 `/api/stats/*` 同一条结构约定）。
 * ⚠️ `limit` 统一 1..100、默认 50；非法值按默认值处理（与句库列表同一实现）。
 */
export const leaderboardsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const LIMIT_DESC = `1..${MAX_SITE_LEADERBOARD_LIMIT}，默认 ${DEFAULT_SITE_LEADERBOARD_LIMIT}`

const limitQuery = z.object({
  limit: z.string().optional().openapi({ description: LIMIT_DESC }),
})

const streakRoute = createRoute({
  method: 'get',
  path: '/streak',
  tags: ['排行榜'],
  summary: '全站联战排行榜（当前连续天数降序，公开）',
  description:
    '公开接口，不带身份。\n\n' +
    '· 按 `users.streak_days` 当前连续天数降序；只列 `streakDays > 0` 的正常账号\n' +
    '· 并列时按 userId 升序（先来的在前）\n' +
    '· `total` 是满足条件的全量人数，不是本页条数\n\n' +
    '⚠️ 对应页面上的「🔥 连战最久」。',
  request: { query: limitQuery },
  responses: {
    200: {
      content: { 'application/json': { schema: StreakLeaderboardResponseSchema } },
      description: '成功',
    },
  },
})

leaderboardsRoutes.openapi(streakRoute, async (c) => {
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, DEFAULT_SITE_LEADERBOARD_LIMIT, MAX_SITE_LEADERBOARD_LIMIT)
  return c.json({ ok: true as const, data: await topStreakLeaderboard(limit) }, 200)
})

const averageRoute = createRoute({
  method: 'get',
  path: '/average',
  tags: ['排行榜'],
  summary: '全站平均成绩排行榜（已确认参与的平均最佳成绩，公开）',
  description:
    '公开接口，不带身份。\n\n' +
    '· 平均值 = 该用户**已确认**参与记录的 `best_score` 平均（`participations` 一人一句一行）\n' +
    '· 同一句读很多次只取该句最高分，不按提交次数重复计数；待确认的成绩不计入\n' +
    '· 只列有已确认成绩的正常账号；并列时按 userId 升序\n' +
    '· `averageScore` 保留两位小数；`sentenceCount` 是平均值分母（参与并确认的句子数）\n' +
    '· `total` 是有已确认成绩的全量用户数，不是本页条数\n\n' +
    '⚠️ 对应页面上的「👍 表现最佳」。',
  request: { query: limitQuery },
  responses: {
    200: {
      content: { 'application/json': { schema: AverageLeaderboardResponseSchema } },
      description: '成功',
    },
  },
})

leaderboardsRoutes.openapi(averageRoute, async (c) => {
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, DEFAULT_SITE_LEADERBOARD_LIMIT, MAX_SITE_LEADERBOARD_LIMIT)
  return c.json({ ok: true as const, data: await topAverageLeaderboard(limit) }, 200)
})

const cookiesRoute = createRoute({
  method: 'get',
  path: '/cookies',
  tags: ['排行榜'],
  summary: '全站实时饼干数量排行榜（当前可用余额降序，公开）',
  description:
    '公开接口，不带身份。\n\n' +
    '· 按 `users.cookies` **当前可用余额**降序（不是历史累计获得）；花掉饼干后名次立刻变化\n' +
    '· 只列 `cookies > 0` 的正常账号；并列时按 userId 升序\n' +
    '· `total` 是满足条件的全量人数，不是本页条数\n\n' +
    '⚠️ 对应页面上的「🍪 饼干最多」。',
  request: { query: limitQuery },
  responses: {
    200: {
      content: { 'application/json': { schema: CookieLeaderboardResponseSchema } },
      description: '成功',
    },
  },
})

leaderboardsRoutes.openapi(cookiesRoute, async (c) => {
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, DEFAULT_SITE_LEADERBOARD_LIMIT, MAX_SITE_LEADERBOARD_LIMIT)
  return c.json({ ok: true as const, data: await topCookieLeaderboard(limit) }, 200)
})
