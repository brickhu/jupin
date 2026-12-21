import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  CookieLeaderboardResponseSchema,
  ParticipationLeaderboardResponseSchema,
  StreakLeaderboardResponseSchema,
} from '../openapi/site-leaderboard-schemas'
import { clampLimit } from '../services/article-list'
import {
  DEFAULT_SITE_LEADERBOARD_LIMIT,
  MAX_SITE_LEADERBOARD_LIMIT,
  topCookieLeaderboard,
  topParticipationLeaderboard,
  topStreakLeaderboard,
} from '../services/site-rankings'

/**
 * ⭐ **全站排行榜**（`/api/leaderboards/*`，公开）—— 分类面板「排行榜」入口用的三张榜。
 *
 *   · `GET /api/leaderboards/streak`  —— 联战（连战）排行榜：当前连续天数降序；
 *   · `GET /api/leaderboards/participation` —— 参与次数排行榜：已出分提交次数降序
 *     （同一句反复读逐次计数，含待确认；与个人主页「挑战回合」同口径）；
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

const participationRoute = createRoute({
  method: 'get',
  path: '/participation',
  tags: ['排行榜'],
  summary: '全站参与次数排行榜（已出分提交次数降序，公开）',
  description:
    '公开接口，不带身份。\n\n' +
    '· 按 `submissions` 中 `status=scored` 的提交次数降序；同一句反复读逐次计数\n' +
    '· 出分即计入（含还没确认的提交），与个人主页「挑战回合」同一口径；失败检测不计\n' +
    '· 只列次数 > 0 的正常账号；并列时按 userId 升序\n' +
    '· `participationCount` 是已出分提交总数；`total` 是至少有一次已出分提交的全量用户数\n' +
    '· `total` 不是本页条数\n\n' +
    '⚠️ 对应页面上的「📖 参与最多」。',
  request: { query: limitQuery },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationLeaderboardResponseSchema } },
      description: '成功',
    },
  },
})

leaderboardsRoutes.openapi(participationRoute, async (c) => {
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, DEFAULT_SITE_LEADERBOARD_LIMIT, MAX_SITE_LEADERBOARD_LIMIT)
  return c.json({ ok: true as const, data: await topParticipationLeaderboard(limit) }, 200)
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
