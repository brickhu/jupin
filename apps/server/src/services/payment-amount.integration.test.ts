import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GOODS_KIND } from '@jushuo/shared'

/**
 * 支付金额对账的真实 MySQL 回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/payment-amount.integration.test.ts
 * 只用 `zb497it-` 测试用户与 `ZB497…` 测试订单；结束只删这些自己造的行。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('支付金额对账 · 所有商品与两条路径', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let deliverOrder: typeof import('./order').deliverOrder
  let syncOrderFromWx: typeof import('./order').syncOrderFromWx
  let payRoutes: typeof import('../routes/pay').payRoutes
  const userIds: number[] = []
  const orderIds: string[] = []

  async function makeUser(label: string, sessionKey: string | null = null) {
    const openid = `zb497it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [ins] = await db.insert(schema.users).values({
      openid,
      nickname: `B497 ${label}`,
      sessionKey,
    }).$returningId()
    const uid = ins!.id
    userIds.push(uid)
    return uid
  }

  async function makeOrder(uid: number, kind: string, amount = 1000, goodsAmount = 10) {
    const no = 'ZB497' + randomBytes(8).toString('hex').toUpperCase()
    orderIds.push(no)
    await db.insert(schema.payments).values({
      userId: uid,
      outTradeNo: no,
      goodsCode: 'test_' + kind,
      goodsKind: kind,
      goodsAmount,
      amount,
      status: 'pending',
      payEnv: 0,
    })
    return no
  }

  async function paymentOf(no: string) {
    return (await db.select().from(schema.payments).where(eq(schema.payments.outTradeNo, no)))[0]
  }
  async function userOf(uid: number) {
    return (await db.select().from(schema.users).where(eq(schema.users.id, uid)))[0]
  }

  const cases = [
    {
      kind: GOODS_KIND.energy,
      goodsAmount: 10,
      initial: (u: any) => expect(u.energy).toBe(0),
      delivered: (u: any) => expect(u.energy).toBe(10),
    },
    {
      kind: GOODS_KIND.infiniteEnergy,
      goodsAmount: 7,
      initial: (u: any) => expect(u.energyInfiniteUntil).toBeNull(),
      delivered: (u: any) => expect(u.energyInfiniteUntil).toBeTruthy(),
    },
    {
      kind: GOODS_KIND.cookies,
      goodsAmount: 100,
      initial: (u: any) => expect(u.cookies).toBe(0),
      delivered: (u: any) => expect(u.cookies).toBe(100),
    },
  ]

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    deliverOrder = (await import('./order')).deliverOrder
    syncOrderFromWx = (await import('./order')).syncOrderFromWx
    payRoutes = (await import('../routes/pay')).payRoutes
  })

  afterAll(async () => {
    for (const uid of [...userIds].reverse()) {
      await db.delete(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))
      await db.delete(schema.energyLedger).where(eq(schema.energyLedger.userId, uid))
      await db.delete(schema.payments).where(eq(schema.payments.userId, uid))
      await db.delete(schema.users).where(eq(schema.users.id, uid))
    }
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('回调推送：三种商品缺金额 / 少付 / 多付都拒发且保持 pending；金额相等才发货，重复回调不多发', async () => {
    for (const c of cases) {
      const uid = await makeUser('notify-' + c.kind)
      const no = await makeOrder(uid, c.kind, 1000, c.goodsAmount)
      const notify = (totalFee?: number) =>
        payRoutes.request('/notify', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-wx-source': 'test' },
          body: JSON.stringify({ OutTradeNo: no, ...(totalFee === undefined ? {} : { TotalFee: totalFee }) }),
        })

      for (const bad of [undefined, 999, 1001]) {
        const res = await notify(bad)
        expect(res.status).toBe(200)
        expect((await paymentOf(no))?.status).toBe('pending')
        c.initial(await userOf(uid))
      }

      expect((await notify(1000)).status).toBe(200)
      expect((await paymentOf(no))?.status).toBe('paid')
      const firstState = { ...(await userOf(uid)) }
      c.delivered(firstState)

      // 重复回调：仍是 200 成功、幂等；用户资产不会二次增加。
      expect((await notify(1000)).status).toBe(200)
      expect((await paymentOf(no))?.status).toBe('paid')
      const afterDup = (await userOf(uid))!
      expect(afterDup.energy).toBe(firstState.energy)
      expect(afterDup.cookies).toBe(firstState.cookies)
      expect(afterDup.energyInfiniteUntil?.getTime()).toBe(firstState.energyInfiniteUntil?.getTime())
    }
  })

  it('主动查单：三种商品都从 order_fee 对账；缺失/不符不扣代币不发货；相符后重复查单不走外部、不重复发货', async () => {
    for (const c of cases) {
      const uid = await makeUser('query-' + c.kind, c.kind === GOODS_KIND.cookies ? 'mock-session-key' : null)
      let queryCalls = 0
      let currencyCalls = 0
      let notifyCalls = 0
      let nextFee: number | undefined = 1000
      const queryOrder = async () => {
        queryCalls++
        return {
          status: 2,
          wx_order_id: 'wx_' + queryCalls,
          ...(nextFee === undefined ? {} : { order_fee: nextFee }),
        }
      }
      const payCurrency = async () => { currencyCalls++ }
      const notifyProvided = async () => { notifyCalls++ }
      const deps = { queryOrder, payCurrency, notifyProvided } as never

      // 缺失、少付、多付都拒发；饼干也不能先扣微信侧代币。
      for (const bad of [undefined, 999, 1001]) {
        const no = await makeOrder(uid, c.kind, 1000, c.goodsAmount)
        nextFee = bad
        const res = await syncOrderFromWx(no, deps)
        expect(res).toEqual({ ok: false, reason: 'amount' })
        expect((await paymentOf(no))?.status).toBe('pending')
        expect(currencyCalls).toBe(0)
        expect(notifyCalls).toBe(0)
        c.initial(await userOf(uid))
      }

      const no = await makeOrder(uid, c.kind, 1000, c.goodsAmount)
      nextFee = 1000
      const beforeQueryCalls = queryCalls
      const first = await syncOrderFromWx(no, deps)
      expect(first).toEqual({ ok: true, delivered: true, amount: c.goodsAmount })
      c.delivered(await userOf(uid))
      expect(currencyCalls).toBe(c.kind === GOODS_KIND.cookies ? 1 : 0)
      expect(notifyCalls).toBe(c.kind === GOODS_KIND.cookies ? 0 : 1)
      expect(queryCalls).toBe(beforeQueryCalls + 1)

      const afterFirst = (await userOf(uid))!
      const second = await syncOrderFromWx(no, deps)
      expect(second).toEqual({ ok: true, delivered: false, amount: c.goodsAmount })
      const afterSecond = (await userOf(uid))!
      expect(afterSecond.energy).toBe(afterFirst.energy)
      expect(afterSecond.cookies).toBe(afterFirst.cookies)
      expect(afterSecond.energyInfiniteUntil?.getTime()).toBe(afterFirst.energyInfiniteUntil?.getTime())
      expect(queryCalls).toBe(beforeQueryCalls + 1)
      expect(currencyCalls).toBe(c.kind === GOODS_KIND.cookies ? 1 : 0)
    }
  })

  it('deliverOrder 直接调用也不允许缺金额（所有商品统一底线）', async () => {
    for (const c of cases) {
      const uid = await makeUser('direct-' + c.kind)
      const no = await makeOrder(uid, c.kind, 1000, c.goodsAmount)
      expect(await deliverOrder({ outTradeNo: no })).toEqual({ ok: false, reason: 'amount' })
      expect(await deliverOrder({ outTradeNo: no, actualPriceFen: 999 })).toEqual({ ok: false, reason: 'amount' })
      expect((await paymentOf(no))?.status).toBe('pending')
      c.initial(await userOf(uid))
    }
  })
})
