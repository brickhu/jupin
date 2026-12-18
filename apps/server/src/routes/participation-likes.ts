import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { PARTICIPATION_ID_LENGTH } from '@jushuo/shared'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  errorResponse,
  MyParticipationLikesResponseSchema,
  ParticipationLikeResponseSchema,
} from '../openapi/schemas'
import {
  listMyParticipationLikes,
  setParticipationLike,
} from '../services/participation-likes'

/**
 * ⭐⭐ **参与点赞**（2026-12-18）—— 挂在 `/api/user/participation-likes` 下
 * ⇒ 受 `/api/user/*` 的 authMiddleware 保护（点赞要身份：未加入 ⇒ 加入页）。
 *
 * 三条：
 *   · `GET    /?articleId=`                 我在这句点过赞的参与记录 id（给卡片标已赞）
 *   · `PUT    /{participationId}`           点赞（幂等）
 *   · `DELETE /{participationId}`           取消赞（幂等）
 *
 * ⚠️ 点赞的是参与记录（`participations.id`，派生地址），不是 submission；
 *    公开的点赞数在排行榜列表行的 `likeCount`（`/api/article/{id}/participations`）。
 * ⚠️ 「我赞没赞」只在鉴权的这条接口里给，公开榜单响应不带「我的」字段。
 */
export const participationLikesRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const RE_PARTICIPATION_ID = new RegExp('^[0-9a-f]{' + PARTICIPATION_ID_LENGTH + '}$')

const myLikesRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['我的'],
  summary: '我在这一句点赞过的参与记录',
  security: [{ userToken: [] }],
  request: {
    query: z.object({ articleId: z.string().openapi({ description: '句子 id' }) }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: MyParticipationLikesResponseSchema } },
      description: '成功（ids 只含我点过赞的参与记录）',
    },
    400: errorResponse('缺 articleId 参数'),
  },
})

participationLikesRoutes.openapi(myLikesRoute, async (c) => {
  const articleId = (c.req.query('articleId') ?? '').trim()
  if (!articleId) return c.json({ ok: false, error: '缺 articleId 参数' }, 400)
  const ids = await listMyParticipationLikes(c.get('userId'), articleId)
  return c.json({ ok: true, data: { ids } }, 200)
})

const likeRoute = createRoute({
  method: 'put',
  path: '/{participationId}',
  tags: ['我的'],
  summary: '给这条参与记录点赞',
  security: [{ userToken: [] }],
  request: {
    params: z.object({
      participationId: z.string().openapi({ description: '参与记录 id（participations.id，24 位十六进制）' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationLikeResponseSchema } },
      description: '成功（幂等；likeCount 是这次请求之后的权威值）',
    },
    404: errorResponse('没有这条参与记录 / 还没上榜'),
  },
})

participationLikesRoutes.openapi(likeRoute, async (c) => {
  const participationId = c.req.param('participationId')
  if (!RE_PARTICIPATION_ID.test(participationId)) {
    return c.json({ ok: false as const, error: '没有这条参与记录' }, 404)
  }
  const result = await setParticipationLike(c.get('userId'), participationId, true)
  if (!result) return c.json({ ok: false as const, error: '没有这条参与记录' }, 404)
  return c.json(
    { ok: true as const, data: { participationId, liked: result.liked, likeCount: result.likeCount } },
    200,
  )
})

const unlikeRoute = createRoute({
  method: 'delete',
  path: '/{participationId}',
  tags: ['我的'],
  summary: '取消这条参与记录的赞',
  security: [{ userToken: [] }],
  request: {
    params: z.object({
      participationId: z.string().openapi({ description: '参与记录 id（participations.id，24 位十六进制）' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationLikeResponseSchema } },
      description: '成功（幂等；likeCount 是这次请求之后的权威值）',
    },
    404: errorResponse('没有这条参与记录 / 还没上榜'),
  },
})

participationLikesRoutes.openapi(unlikeRoute, async (c) => {
  const participationId = c.req.param('participationId')
  if (!RE_PARTICIPATION_ID.test(participationId)) {
    return c.json({ ok: false as const, error: '没有这条参与记录' }, 404)
  }
  const result = await setParticipationLike(c.get('userId'), participationId, false)
  if (!result) return c.json({ ok: false as const, error: '没有这条参与记录' }, 404)
  return c.json(
    { ok: true as const, data: { participationId, liked: result.liked, likeCount: result.likeCount } },
    200,
  )
})
