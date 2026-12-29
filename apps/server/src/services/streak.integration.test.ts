import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * 连战 recordRead 的真实 MySQL 并发回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/streak.integration.test.ts
 * 仅创建带 `zb493it-` 前缀的用户，结束后按 id 清理自己的用户行。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('recordRead · 真实数据库并发安全', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let recordRead: typeof import('./streak').recordRead
  const userIds: number[] = []

  async function makeUser(label: string, state: { days: number; last: string | null; best?: number }) {
    const openid = `zb493it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [ins] = await db.insert(schema.users).values({
      openid,
      nickname: `B493 ${label}`,
      streakDays: state.days,
      streakBest: state.best ?? state.days,
      lastReadDate: state.last,
    }).$returningId()
    const uid = ins!.id
    userIds.push(uid)
    return uid
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    recordRead = (await import('./streak')).recordRead
  })

  afterAll(async () => {
    for (const uid of [...userIds].reverse()) await db.delete(schema.users).where(eq(schema.users.id, uid))
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('同一天并发读两次：一次计入、一次不计入，最终只加一天', async () => {
    const uid = await makeUser('same-day', { days: 0, last: null })
    const date = '2026-12-27'
    const results = await Promise.all([
      recordRead(uid, date),
      recordRead(uid, date),
      recordRead(uid, date),
    ])
    expect(results.filter((r) => r.counted)).toHaveLength(1)
    expect(results.filter((r) => !r.counted)).toHaveLength(2)
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, uid))
    expect(row?.streakDays).toBe(1)
    expect(row?.streakBest).toBe(1)
    expect(row?.lastReadDate).toBe(date)
  })

  it('必须等前一个事务提交后再按最新状态计算：不会基于旧快照把 streak 写回 1', async () => {
    const uid = await makeUser('stale-snapshot', { days: 5, last: '2026-12-24', best: 5 })
    let signalLocked!: () => void
    const locked = new Promise<void>((resolve) => { signalLocked = resolve })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })

    const holder = db.transaction(async (tx) => {
      await tx.update(schema.users).set({
        streakDays: 5,
        streakBest: 5,
        lastReadDate: '2026-12-26',
      }).where(eq(schema.users.id, uid))
      signalLocked()
      await gate
    })
    await locked

    let settled = false
    const pending = recordRead(uid, '2026-12-27').finally(() => { settled = true })
    // 让 recordRead 的 SELECT ... FOR UPDATE 真的开始等锁；即使未等到也不影响最终断言。
    await new Promise((r) => setTimeout(r, 80))
    expect(settled).toBe(false)
    release()
    await holder
    const result = await pending
    expect(result.counted).toBe(true)
    // 旧快照 12-24 会算出 streak=1；正确等锁后读到 12-26 并续成 6。
    expect(result.state.streakDays).toBe(6)
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, uid))
    expect(row?.streakDays).toBe(6)
    expect(row?.streakBest).toBe(6)
    expect(row?.lastReadDate).toBe('2026-12-27')
  })
})
