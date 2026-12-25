import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { FollowStateResponseSchema, errorResponse } from '../openapi/schemas'
import { setFollow } from '../services/follows'

/**
 * ⭐ **关注 / 取关**（prd §7.10，2026-12-25 定）—— 挂在 `/api/user/follows` 下
 * ⇒ 受 `/api/user/*` 的 authMiddleware 保护（关注要身份：未加入 → 加入页）。
 *
 * · `PUT    /{userId}`  关注（幂等）
 * · `DELETE /{userId}`  取关（幂等）
 *
 * ⚠️ 只返回写后的 `followerCount`（权威值）；本人不能关注自己；被禁账号 404。
 *    关注 / 粉丝列表页还没做 —— 这里只服务主页按钮和计数。
 */
export const followsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const targetParams = z.object({ userId: z.string().openapi({ description: '被关注用户的 id' }) })

function targetIdOf(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}

const followRoute = createRoute({
  method: 'put',
  path: '/{userId}',
  tags: ['我的'],
  summary: '关注一个用户（幂等）',
  security: [{ userToken: [] }],
  request: { params: targetParams },
  responses: {
    200: {
      content: { 'application/json': { schema: FollowStateResponseSchema } },
      description: '成功（幂等；followerCount 是这次请求之后的权威值）',
    },
    400: errorResponse('不能关注自己'),
    404: errorResponse('这个用户不存在'),
  },
})

followsRoutes.openapi(followRoute, async (c) => {
  const id = targetIdOf(c.req.param('userId'))
  if (id === null) return c.json({ ok: false as const, error: '这个用户不存在' }, 404)
  const result = await setFollow(c.get('userId'), id, true)
  if (result.kind === 'self') return c.json({ ok: false as const, error: '不能关注自己' }, 400)
  if (result.kind === 'not_found') return c.json({ ok: false as const, error: '这个用户不存在' }, 404)
  return c.json(
    { ok: true as const, data: { userId: id, following: result.following, followerCount: result.followerCount } },
    200,
  )
})

const unfollowRoute = createRoute({
  method: 'delete',
  path: '/{userId}',
  tags: ['我的'],
  summary: '取消关注一个用户（幂等）',
  security: [{ userToken: [] }],
  request: { params: targetParams },
  responses: {
    200: {
      content: { 'application/json': { schema: FollowStateResponseSchema } },
      description: '成功（幂等；followerCount 是这次请求之后的权威值）',
    },
    400: errorResponse('不能关注自己'),
    404: errorResponse('这个用户不存在'),
  },
})

followsRoutes.openapi(unfollowRoute, async (c) => {
  const id = targetIdOf(c.req.param('userId'))
  if (id === null) return c.json({ ok: false as const, error: '这个用户不存在' }, 404)
  const result = await setFollow(c.get('userId'), id, false)
  if (result.kind === 'self') return c.json({ ok: false as const, error: '不能关注自己' }, 400)
  if (result.kind === 'not_found') return c.json({ ok: false as const, error: '这个用户不存在' }, 404)
  return c.json(
    { ok: true as const, data: { userId: id, following: result.following, followerCount: result.followerCount } },
    200,
  )
})
