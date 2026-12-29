import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const ORDER = read('./order.ts')
const PAY_ROUTE = read('../routes/pay.ts')

describe('支付金额对账 · 所有商品同一底线', () => {
  it('deliverOrder 强制 actualPriceFen 为有限数字且与订单金额完全相等（缺失即拒发）', () => {
    expect(ORDER).toContain("typeof input.actualPriceFen !== 'number'")
    expect(ORDER).toContain('!Number.isFinite(input.actualPriceFen)')
    expect(ORDER).toContain('input.actualPriceFen !== pay.amount')
    expect(ORDER).toContain("reason: 'amount' as const")
    expect(ORDER).not.toContain('input.actualPriceFen !== undefined && input.actualPriceFen !== pay.amount')
  })

  it('主动查单的 order_fee 对账在 currency_pay 与 deliverOrder 之前；三种商品都传 actualPriceFen', () => {
    const sync = ORDER.slice(ORDER.indexOf('export async function syncOrderFromWx'))
    const feeCheck = sync.indexOf('const feeNumber = Number(order.order_fee)')
    const fail = sync.indexOf("return { ok: false as const, reason: 'amount' as const }", feeCheck)
    const currency = sync.indexOf('await (opts.payCurrency ?? currencyPay)({')
    const deliver = sync.indexOf('const res = await deliverOrder({')
    expect(feeCheck).toBeGreaterThan(-1)
    expect(fail).toBeGreaterThan(feeCheck)
    expect(currency).toBeGreaterThan(fail)
    expect(deliver).toBeGreaterThan(currency)
    expect(sync).toContain('actualPriceFen,')
    expect(sync).not.toContain('...(isCookies && Number.isFinite(fee)')
    expect(sync).not.toContain('if (isCookies) {\n    if (Number.isFinite(fee)')
  })

  it('推送路径把解析到的 actualPriceFen（可能 undefined）原样交给 deliverOrder，缺失由中心拒绝', () => {
    expect(PAY_ROUTE).toContain('ActualPrice')
    expect(PAY_ROUTE).toContain('TotalFee')
    expect(PAY_ROUTE).toContain('actualPriceFen,')
  })
})
