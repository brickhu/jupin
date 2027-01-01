import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { PointsLeaderboardResponseSchema } from '../openapi/site-leaderboard-schemas'
import { clampLimit } from '../services/article-list'
import {
  DEFAULT_SITE_LEADERBOARD_LIMIT,
  MAX_SITE_LEADERBOARD_LIMIT,
  topPointsLeaderboard,
} from '../services/site-rankings'

/**
 * ⭐ **经验排行榜（用户积分榜）**（`/api/leaderboards/points`，公开）—— 分类面板「经验排行榜」入口。
 *
 *   · `GET /api/leaderboards/points?period=day|week|month|total` —— 按用户积分排序：
 *     日榜（北京时间今天 00:00 起获得的积分）/ 周榜（本周一 00:00 起）/ 月榜（本月 1 日 00:00 起）/
 *     总榜（全部时间累计，缺省）。
 *
 * ⚠️ 公开接口：不带身份、不带「我的」字段（页面只展示全站公开名次）。
 * ⚠️ 四榜响应形状相同（名次 + 用户 + `points`），所以用一个 `period` 参数分发，
 *    由同一份 schema 与 shared 类型对齐。
 * ⚠️ `limit` 统一 1..100、默认 50；非法值按默认值处理（与句库列表同一实现）。
 * ⚠️ 句子内的金句榜是另一套（按该句最佳成绩），不在这里。
 */
export const leaderboardsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const LIMIT_DESC = `1..${MAX_SITE_LEADERBOARD_LIMIT}，默认 ${DEFAULT_SITE_LEADERBOARD_LIMIT}`

const pointsRoute = createRoute({
  method: 'get',
  path: '/points',
  tags: ['排行榜'],
  summary: '经验排行榜（日榜 / 周榜 / 月榜 / 总榜，公开）',
  description:
    '公开接口，不带身份。按 `point_ledger` 的积分入账排序（积分只增不减）。\n\n' +
    '· `period=day`：北京时间今天（00:00 起）获得的积分之和\n' +
    '· `period=week`：北京时间本周（周一 00:00 起）获得的积分之和\n' +
    '· `period=month`：北京时间本月（1 日 00:00 起）获得的积分之和\n' +
    '· `period=total`（缺省）：全部时间累计积分\n' +
    '· 积分归属时刻：朗读归 `submissions.created_at`，背单词归 `point_ledger.created_at`\n' +
    '· 只列正常账号且该榜积分 > 0 的用户；并列时按 userId 升序\n' +
    '· `items[].points` 是该榜的积分数；`total` 是满足条件的全量人数，不是本页条数\n\n' +
    '⚠️ 对应页面上的「日榜 / 周榜 / 月榜 / 总榜」。',
  request: {
    query: z.object({
      period: z
        .enum(['day', 'week', 'month', 'total'])
        .optional()
        .openapi({ description: '时间窗：day=今天、week=本周、month=本月、total=全部（缺省）' }),
      limit: z.string().optional().openapi({ description: LIMIT_DESC }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: PointsLeaderboardResponseSchema } },
      description: '成功',
    },
  },
})

leaderboardsRoutes.openapi(pointsRoute, async (c) => {
  const q = c.req.valid('query')
  const limit = clampLimit(q.limit, DEFAULT_SITE_LEADERBOARD_LIMIT, MAX_SITE_LEADERBOARD_LIMIT)
  return c.json({ ok: true as const, data: await topPointsLeaderboard(q.period ?? 'total', limit) }, 200)
})
