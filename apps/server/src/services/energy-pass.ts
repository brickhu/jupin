import { eq } from 'drizzle-orm'
import { energyPassEndAt } from '@jushuo/shared'

import type { Executor } from '../db'
import { users } from '../db/schema'
import { recordInfinitePassPurchase } from './energy'

/**
 * ⭐ 无限能量包的**发货**（见 prd §7.7 / services/order.ts 的 deliverOrder）。
 *
 * ⚠️⚠️ 它与能量点数走**完全不同的路径**：不改 `users.energy`，只写一个截止时间列
 *    （生效期内的"不扣能量"是 `services/energy.ts` 判这一列做到的）。
 * ⭐ 购买成功会在 `energy_ledger` 记一行**权益流水**（`reason='infinite_pass'`、`delta=0`、
 *    `refType='purchase'`、`refId=outTradeNo`）—— 让能量流水里能看到「购买无限能量包」；
 *    写表走 `services/energy.ts` 的 `recordInfinitePassPurchase`（唯一写入方）。
 *
 * ⚠️ **叠加而不是覆盖**：提前续费从现有截止日往后续（纯函数在 shared/energy-pass.ts，
 *    这里只负责加行锁读写）。
 * ⚠️ 幂等由 `payments.status === 'paid'` 保证（deliverOrder 的行锁）：
 *    推送重试 15 次也只会走一次这里。
 */
export async function extendEnergyPass(
  ex: Executor,
  userId: number,
  days: number,
  outTradeNo: string,
  now: Date = new Date(),
): Promise<Date | null> {
  /** ⚠️ 行锁：与提交扣能量抢同一行时排队，"买包"与"提交"并发也不会读到旧截止日 */
  const [row] = await ex
    .select({ until: users.energyInfiniteUntil })
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
    .limit(1)
  if (!row) return null

  const until = energyPassEndAt(row.until, days, now)
  await ex.update(users).set({ energyInfiniteUntil: until }).where(eq(users.id, userId))
  /** ⭐ 权益流水（delta=0）：同一事务里记账，重复发货由幂等键挡住 */
  await recordInfinitePassPurchase(ex, { userId, outTradeNo })
  return until
}
