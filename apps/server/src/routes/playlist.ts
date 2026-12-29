/**
 * ⭐⭐ **播放列表**（用户 2026-12-05 定）—— 首页"下一首刷什么"的唯一来源。
 *
 *   GET /api/playlist?tag=&seed=&cursor=&limit=&lockId=
 *     · **公开**（匿名也能刷），但**认得出身份才个性化**（可选身份中间件）；
 *     · 分类是**召回层的硬过滤**（不放宽、不混入别的分类）。
 *
 *   POST /api/user/article-views   批量上报「刷到 / 读完」
 *   POST /api/user/article-events  上报播放 / 完播 / 暂停 / 停留
 *     · 两条都要身份：个性化与行为数据必须有主人；未注册不写任何行。
 *     · 两条都注册在 `userPlaylistRoutes`（用户命名空间），不在公开的 `playlistRoutes`。
 */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import { authMiddleware } from '../middleware/auth'
import type { Variables } from '../middleware/auth'
import { recordArticleViews } from '../services/article-views'
import { recordArticleEvents } from '../services/article-events'
import { buildPlaylist, PLAYLIST_BATCH } from '../services/playlist'
import { defaultHook } from '../openapi'
import { EventReportResponseSchema, PlaylistResponseSchema, ViewReportResponseSchema } from '../openapi/schemas'

const playlistRoute = createRoute({
  method: 'get',
  path: '/api/playlist',
  tags: ['句库'],
  summary: '播放列表（个性化队列；分类硬过滤；游标分页）',
  request: {
    query: z.object({
      tag: z.string().optional(),
      seed: z.string().optional(),
      cursor: z.string().optional(),
      limit: z.string().optional(),
      lockId: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: PlaylistResponseSchema } },
      description: '成功（`nextCursor` 为 null 表示这个分类/池子已经到底）',
    },
  },
})

const viewsRoute = createRoute({
  method: 'post',
  path: '/api/user/article-views',
  tags: ['用户'],
  summary: '上报刷到/读完（驱动下一批推荐）',
  security: [{ userToken: [] }],
  request: {
    body: { content: { 'application/json': { schema: z.object({ items: z.array(z.object({ articleId: z.string(), score: z.number().optional() })) }) } } },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ViewReportResponseSchema } },
      description: '成功',
    },
  },
})

/**
 * ⭐ **上报播放行为**（鉴权）—— 播放量 / 完播率 / 停留时长的唯一来源。
 * ⚠️ 与 `article-views` 分工：那条答"刷到/读完"，这条答"听了没、听了多久"。
 */
const eventsRoute = createRoute({
  method: 'post',
  path: '/api/user/article-events',
  tags: ['用户'],
  summary: '上报播放行为（开始播放 / 播完 / 暂停 / 停留）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            items: z.array(
              z.object({
                articleId: z.string(),
                kind: z.enum(['play', 'complete', 'pause', 'skip']),
                ms: z.number().optional(),
              }),
            ),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: EventReportResponseSchema } },
      description: '成功',
    },
  },
})

export const playlistRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

playlistRoutes.openapi(playlistRoute, async (c) => {
  const q = c.req.valid('query')
  const userId = Number(c.get('userId') ?? 0) || 0
  const limit = Number(q.limit) > 0 ? Math.min(30, Number(q.limit)) : PLAYLIST_BATCH
  /**
   * ⚠️ `seed` 为空时**服务端生成一个**：调用方没传也不能报错，
   *    但同一个 seed 必须能复现整条队列 —— 所以只在这里兜底，不做随机。
   */
  const seed = q.seed || 'auto:' + new Date().toISOString().slice(0, 10)
  const data = await buildPlaylist({
    userId,
    tag: q.tag || undefined,
    seed,
    cursor: q.cursor || undefined,
    limit,
    lockId: q.lockId || undefined,
  })
  return c.json({ ok: true, data }, 200)
})

export const userPlaylistRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })
userPlaylistRoutes.openapi(viewsRoute, async (c) => {
  const userId = Number(c.get('userId') ?? 0)
  const body = c.req.valid('json')
  const count = await recordArticleViews(userId, body.items ?? [])
  return c.json({ ok: true, data: { recorded: count } }, 200)
})

userPlaylistRoutes.openapi(eventsRoute, async (c) => {
  const userId = Number(c.get('userId') ?? 0)
  const body = c.req.valid('json')
  const count = await recordArticleEvents(userId, body.items ?? [])
  return c.json({ ok: true, data: { recorded: count } }, 200)
})
