import { and, desc, eq, lt } from 'drizzle-orm'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import { db } from '../db'
import { payments } from '../db/schema'
import type { GoodsKind } from '@jushuo/shared'
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { UserOrdersResponseSchema, errorResponse } from '../openapi/schemas'

/**
 * ⭐ 订单中心（`GET /api/user/orders`）—— 微信审核要求的订单中心页数据源。
 *
 * ⚠️ 只读当前用户的 payments 行，按 id 倒序（= 下单时间倒序）；游标 before = 上一页最后一条 id。
 * ⚠️ 商品标题不在 payments 上（历史订单保留的是 goodsCode 快照），端侧按 code 映射，
 *    映射不到时按 kind/goodsAmount 兜底。
 */
export const ordersRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const listOrdersRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['我的'],
  summary: '我的订单（订单中心）',
  security: [{ userToken: [] }],
  request: {
    query: z.object({
      before: z.string().optional().openapi({ description: '上一页最后一条订单的 id' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: UserOrdersResponseSchema } },
      description: '成功',
    },
    400: errorResponse('before 不合法'),
  },
})

ordersRoutes.openapi(listOrdersRoute, async (c) => {
  const userId = c.get('userId')
  const rawBefore = c.req.query('before')
  const before = rawBefore !== undefined && rawBefore !== '' ? Number(rawBefore) : null
  if (before !== null && !Number.isInteger(before)) {
    return c.json({ ok: false, error: 'before 不合法' }, 400)
  }
  const rows = await db
    .select({
      id: payments.id,
      outTradeNo: payments.outTradeNo,
      goodsCode: payments.goodsCode,
      goodsKind: payments.goodsKind,
      goodsAmount: payments.goodsAmount,
      amount: payments.amount,
      status: payments.status,
      createdAt: payments.createdAt,
      paidAt: payments.paidAt,
      deliveredAt: payments.deliveredAt,
    })
    .from(payments)
    .where(
      before === null
        ? eq(payments.userId, userId)
        : and(eq(payments.userId, userId), lt(payments.id, before)),
    )
    .orderBy(desc(payments.id))
    .limit(21)

  const page = rows.slice(0, 20)
  return c.json(
    {
      ok: true,
      data: {
        items: page.map((r) => ({
          outTradeNo: r.outTradeNo,
          goodsCode: r.goodsCode,
          kind: r.goodsKind as GoodsKind,
          goodsAmount: Number(r.goodsAmount) || 0,
          amountFen: Number(r.amount) || 0,
          status: r.status as 'pending' | 'paid' | 'refunded' | 'failed' | 'closed',
          createdAt: r.createdAt.toISOString(),
          paidAt: r.paidAt ? r.paidAt.toISOString() : null,
          deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null,
        })),
        nextBefore: rows.length > 20 ? page[page.length - 1]!.id : null,
      },
    },
    200,
  )
})
