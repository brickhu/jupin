import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { errorResponse, FolloweeReadersResponseSchema } from '../openapi/schemas'
import { followeeReadersOf } from '../services/followee-readers'

/**
 * ⭐ **关注的人跟读者**（prd §7.1c，2026-12-27 定）—— 挂在 `/api/user/followee-readers` 下
 * ⇒ 受 `/api/user/*` 的 authMiddleware 保护（**必须登录**：答案是"我关注的人"，不是公开统计）。
 *
 * `GET /?ids=a,b,c`：批量（≤100 句）返回每句最多一位（最后参与）的关注者昵称，用于 player 的
 * 「飞等N人跟读」文案。公开的 `/api/stats/participation` 保持"对所有人一样"，
 * 不掺观看者相关字段。
 */
export const followeeReadersRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/** 与 `/api/stats` 的批次上限一致：一屏 / 一个列表最多 100 句 */
const MAX_IDS = 100

const route = createRoute({
  method: 'get',
  path: '/',
  tags: ['我的'],
  summary: '我关注的人里，跟读过这几句的人（批量）',
  security: [{ userToken: [] }],
  request: {
    query: z.object({
      ids: z.string().optional().openapi({ description: `逗号分隔的句子 id，最多 ${MAX_IDS} 个` }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: FolloweeReadersResponseSchema } },
      description: '成功（按请求的 ids 零值补齐；匿名不会走到这里）',
    },
    400: errorResponse(`ids 为空或超过 ${MAX_IDS} 个`),
  },
})

followeeReadersRoutes.openapi(route, async (c) => {
  const raw = c.req.valid('query').ids
  const ids = [...new Set((raw ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0))]
  if (ids.length === 0 || ids.length > MAX_IDS) {
    return c.json({ ok: false as const, error: `ids 不能为空，且最多 ${MAX_IDS} 个` }, 400)
  }
  const items = await followeeReadersOf(ids, c.get('userId'))
  return c.json({ ok: true as const, data: { items } }, 200)
})
