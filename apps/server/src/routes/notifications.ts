import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  errorResponse,
  NotificationListResponseSchema,
  NotificationReadResponseSchema,
  NotificationUnreadResponseSchema,
} from '../openapi/schemas'
import {
  countUnreadNotifications,
  listNotifications,
  markNotificationsRead,
  NOTIFICATION_PAGE_DEFAULT,
  NOTIFICATION_PAGE_MAX,
} from '../services/notifications'

/**
 * ⭐ **站内通知中心**（prd §7.13，2026-12-27 定）—— 挂在 `/api/user/notifications` 下
 * ⇒ 受 `/api/user/*` 的 authMiddleware 保护；**只有收件人自己**能读 / 标已读。
 *
 * 三条：
 *   · `GET  /?cursor=&limit=`  我的通知（倒序，游标分页）+ 未读数
 *   · `GET  /unread-count`     只要未读数（用户面板入口的 `N 条未读`）
 *   · `POST /read`             `{ ids: number[] }` 标指定几条已读，或 `{ all: true }` 全部已读
 *
 * ⚠️ 通知的**产生**不在这里：点赞 / 关注 / 首次读完的写入方各自在同一个事务里调
 *    services/notifications.ts 的统一写入口 `dispatchNotification(...)`；
 *    类型、文案、去向、去重都在 shared 的 `NOTIFICATION_TYPES` 目录（加类型不用改本路由）。
 */
export const notificationsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['我的'],
  summary: '我的通知（倒序 + 未读数 + 游标分页）',
  security: [{ userToken: [] }],
  request: {
    query: z.object({
      cursor: z.string().optional().openapi({ description: '上一页最后一条的 id（倒序翻页）' }),
      limit: z.string().optional().openapi({ description: '一次几条；默认 20，最多 50' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: NotificationListResponseSchema } },
      description: '成功（nextCursor 为 null 表示已经到底）',
    },
  },
})

notificationsRoutes.openapi(listRoute, async (c) => {
  const userId = c.get('userId')
  const limitRaw = Number(c.req.query('limit'))
  const limit = Number.isFinite(limitRaw)
    ? Math.min(NOTIFICATION_PAGE_MAX, Math.max(5, Math.trunc(limitRaw)))
    : NOTIFICATION_PAGE_DEFAULT
  const cursorRaw = Number(c.req.query('cursor'))
  const cursor = Number.isFinite(cursorRaw) && cursorRaw > 0 ? Math.trunc(cursorRaw) : null
  return c.json({ ok: true as const, data: await listNotifications(userId, cursor, limit) }, 200)
})

const unreadRoute = createRoute({
  method: 'get',
  path: '/unread-count',
  tags: ['我的'],
  summary: '我的未读通知数',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: NotificationUnreadResponseSchema } },
      description: '成功',
    },
  },
})

notificationsRoutes.openapi(unreadRoute, async (c) => {
  const unreadCount = await countUnreadNotifications(c.get('userId'))
  return c.json({ ok: true as const, data: { unreadCount } }, 200)
})

const readRoute = createRoute({
  method: 'post',
  path: '/read',
  tags: ['我的'],
  summary: '把通知标为已读（指定 ids 或全部）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            ids: z.array(z.number().int().positive()).max(100).optional(),
            all: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: NotificationReadResponseSchema } },
      description: '成功（data.unreadCount 是这次标记之后的权威未读数）',
    },
    400: errorResponse('缺 ids 或 all（例如 { all: true }）'),
  },
})

notificationsRoutes.openapi(readRoute, async (c) => {
  const userId = c.get('userId')
  const body = c.req.valid('json')
  const ids = Array.isArray(body.ids) ? body.ids : []
  if (body.all !== true && ids.length === 0) {
    return c.json({ ok: false as const, error: '缺 ids 或 all' }, 400)
  }
  const unreadCount = await markNotificationsRead(userId, { all: body.all === true, ids })
  return c.json({ ok: true as const, data: { unreadCount } }, 200)
})
