import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ 守「无限能量包购买要记一条能量流水」（用户 2026-12-18：「无限能量购买，不记录一条能量流水？」）。
 *
 * 口径：
 *   · 发货（services/order.ts → extendEnergyPass）在延长截止日的**同一事务**里写一行
 *     `energy_ledger`：reason='infinite_pass'、delta=0（不改点数余额）、refType='purchase'、refId=outTradeNo；
 *   · 幂等键 (reason, refType, refId, userId) + `.ignore()` ⇒ 重复发货 / 查单兜底也只留一行；
 *   · energy_ledger 的唯一写入方仍是 services/energy.ts（domain-write-guard），
 *     energy-pass.ts 只调它暴露的 recordInfinitePassPurchase。
 *   · delta=0 不影响 `pnpm db:energy` 的对账口径 SUM(delta) = users.energy。
 */
const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url), 'utf-8')
const ENERGY = read('energy.ts')
const PASS = read('energy-pass.ts')
const ORDER = read('order.ts')

describe('无限能量包购买 · 能量流水（权益流水 delta=0）', () => {
  it("ENERGY_REASON 有 infinite_pass；recordInfinitePassPurchase 写 delta=0 的 purchase 流水并幂等", () => {
    expect(ENERGY).toContain("infinitePass: 'infinite_pass'")
    expect(ENERGY).toContain('export async function recordInfinitePassPurchase(')
    const at = ENERGY.indexOf('export async function recordInfinitePassPurchase(')
    const body = ENERGY.slice(at, ENERGY.indexOf('\n}\n', at))
    expect(body).toContain('.insert(energyLedger)')
    expect(body).toContain('.ignore()')
    expect(body).toContain('delta: 0')
    expect(body).toContain('reason: ENERGY_REASON.infinitePass')
    expect(body).toContain("refType: 'purchase'")
    expect(body).toContain('refId: input.outTradeNo')
  })

  it('extendEnergyPass 延长截止日后在同一事务里记流水（调用方传 outTradeNo）', () => {
    expect(PASS).toContain("import { recordInfinitePassPurchase } from './energy'")
    expect(PASS).toContain('outTradeNo: string,')
    const updateAt = PASS.indexOf('await ex.update(users).set({ energyInfiniteUntil: until })')
    const ledgerAt = PASS.indexOf('await recordInfinitePassPurchase(ex, { userId, outTradeNo })')
    expect(updateAt).toBeGreaterThan(-1)
    expect(ledgerAt).toBeGreaterThan(updateAt)
  })

  it('发货调用把订单号 pay.outTradeNo 传进去（幂等 refId）', () => {
    expect(ORDER).toContain('await extendEnergyPass(tx, pay.userId, pay.goodsAmount, pay.outTradeNo)')
    expect(ORDER).not.toContain('不写任何流水')
  })
})
