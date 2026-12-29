import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { plainWordsOf, participationIdOf } from '@jushuo/shared'

/**
 * B503 数据审计 / 定向修复真实 MySQL 回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/data-audit.integration.test.ts
 * 只创建 `zb503it-` 前缀测试用户并清理这些用户；不清库、不修改已有业务数据。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('data audit · 定向修复真实数据库回归', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let auditDataConsistency: typeof import('./data-audit').auditDataConsistency
  let repairDataForUser: typeof import('./data-audit').repairDataForUser
  let repairDataForSubmission: typeof import('./data-audit').repairDataForSubmission
  let ensurePendingParticipation: typeof import('./participations').ensurePendingParticipation
  let article: any
  let wordScores: any[] = []
  const userIds: number[] = []

  function newSubmissionId(): string {
    return ('zb503' + randomBytes(6).toString('hex')).slice(0, 16)
  }

  async function makeUser(label: string, cookies = 0): Promise<number> {
    const openid = `zb503it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [ins] = await db.insert(schema.users).values({
      openid,
      nickname: `B503 ${label}`,
      level: 1,
      cookies,
    }).$returningId()
    const uid = ins!.id
    userIds.push(uid)
    return uid
  }

  async function cleanupUser(uid: number): Promise<void> {
    await db.update(schema.participations)
      .set({ bestSubmissionId: null, pendingSubmissionId: null })
      .where(eq(schema.participations.userId, uid))
    await db.delete(schema.userWordStats).where(eq(schema.userWordStats.userId, uid))
    await db.delete(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))
    await db.delete(schema.pointLedger).where(eq(schema.pointLedger.userId, uid))
    await db.delete(schema.energyLedger).where(eq(schema.energyLedger.userId, uid))
    await db.delete(schema.participations).where(eq(schema.participations.userId, uid))
    await db.delete(schema.submissions).where(eq(schema.submissions.userId, uid))
    await db.delete(schema.users).where(eq(schema.users.id, uid))
  }

  async function addSubmission(uid: number, opts: {
    confirmed?: boolean
    cookiesEarned?: number | null
    wordScores?: unknown
    score?: number
  } = {}): Promise<string> {
    const id = newSubmissionId()
    await db.insert(schema.submissions).values({
      id,
      userId: uid,
      articleId: article.id,
      participationId: participationIdOf(uid, article.id),
      status: 'scored',
      score: (opts.score ?? 80).toFixed(5),
      attemptId: 'b503' + randomBytes(6).toString('hex'),
      wordScores: opts.wordScores === undefined ? null : JSON.stringify(opts.wordScores),
      cookiesEarned: opts.cookiesEarned === undefined ? null : opts.cookiesEarned,
      confirmedAt: opts.confirmed === false ? null : new Date(),
      scoredAt: new Date(),
      createdAt: new Date(),
      attempts: 1,
    })
    return id
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    const audit = await import('./data-audit')
    auditDataConsistency = audit.auditDataConsistency
    repairDataForUser = audit.repairDataForUser
    repairDataForSubmission = audit.repairDataForSubmission
    ensurePendingParticipation = (await import('./participations')).ensurePendingParticipation
    const [a] = await db.select().from(schema.articles).limit(1)
    if (!a || !a.text) throw new Error('RUN_DB_INTEGRATION 需要数据库至少有一条带正文的 articles')
    article = a
    const words = plainWordsOf(article.text).filter((t: string) => /[A-Za-z]/.test(t))
    wordScores = words.map((word: string, i: number) => ({
      word,
      score: i === 0 ? 50 : 90,
      dp: 'none',
    }))
    if (wordScores.length === 0) throw new Error('测试句子没有英文词')
  })

  afterAll(async () => {
    for (const uid of [...userIds].reverse()) await cleanupUser(uid)
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('已确认未领饼干 + 已确认未结算：按用户修复，重复执行无变化、无关用户不动', async () => {
    const uid = await makeUser('claim')
    const other = await makeUser('other', 77)
    const unclaimed = await addSubmission(uid, { cookiesEarned: 10, wordScores: null })

    const report = await auditDataConsistency({ userId: uid })
    expect(report.counts.confirmed_cookie_unclaimed).toBe(1)
    expect(report.counts.confirmed_unsettled).toBe(0)
    const first = await repairDataForUser(uid)
    expect(first.before.totalIssues).toBe(1)
    expect(first.actions.map((a) => a.kind)).toEqual(['confirmed_cookie_unclaimed'])
    expect(first.after.ok).toBe(true)
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))).toHaveLength(1)
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, uid))
    expect(u?.cookies).toBe(10)
    const [otherRow] = await db.select().from(schema.users).where(eq(schema.users.id, other))
    expect(otherRow?.cookies).toBe(77)

    const again = await repairDataForUser(uid)
    expect(again.before.totalIssues).toBe(0)
    expect(again.actions).toEqual([])
    expect(again.after.ok).toBe(true)
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))).toHaveLength(1)
    expect((await db.select().from(schema.submissions).where(eq(schema.submissions.id, unclaimed)))[0]?.cookiesEarned).toBe(10)

    const uid2 = await makeUser('unsettled')
    await addSubmission(uid2, { cookiesEarned: null, wordScores: null, score: 80 })
    const before = await auditDataConsistency({ userId: uid2 })
    expect(before.counts.confirmed_unsettled).toBe(1)
    const settled = await repairDataForUser(uid2)
    expect(settled.actions.map((a) => a.kind)).toEqual(['confirmed_unsettled'])
    expect(settled.after.ok).toBe(true)
    const [s] = await db.select().from(schema.submissions).where(eq(schema.submissions.userId, uid2))
    expect(s?.cookiesEarned).not.toBeNull()
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid2))).toHaveLength(1)
    const repeat = await repairDataForUser(uid2)
    expect(repeat.actions).toEqual([])
    expect(repeat.after.ok).toBe(true)
  })

  it('已确认却残留 pending 指针：走 confirmSubmission 恢复并清空指针', async () => {
    const uid = await makeUser('pending')
    const sid = await addSubmission(uid, { confirmed: false, cookiesEarned: null, wordScores: null })
    await ensurePendingParticipation(db, uid, article.id, sid)
    await db.update(schema.submissions).set({ confirmedAt: new Date(), cookiesEarned: 0 }).where(eq(schema.submissions.id, sid))

    const report = await auditDataConsistency({ userId: uid })
    expect(report.counts.stale_pending_pointer).toBe(1)
    expect(report.issues.find((i) => i.kind === 'stale_pending_pointer')?.submissionId).toBe(sid)
    const repaired = await repairDataForUser(uid)
    expect(repaired.actions.map((a) => a.kind)).toContain('stale_pending_pointer')
    expect(repaired.after.ok).toBe(true)
    const [p] = await db.select().from(schema.participations).where(eq(schema.participations.userId, uid))
    expect(p?.pendingSubmissionId).toBeNull()
    expect(p?.bestSubmissionId).toBe(sid)
    const repeat = await repairDataForUser(uid)
    expect(repeat.actions).toEqual([])
    expect(repeat.after.ok).toBe(true)
  })

  it('单词统计缺失/旧词形/重复与饼干余额不一致：按用户重建、按流水校准且幂等', async () => {
    const uid = await makeUser('stats', 999)
    const sid = await addSubmission(uid, { cookiesEarned: 5, wordScores })
    await db.insert(schema.cookieLedger).values({
      userId: uid,
      delta: 5,
      reason: 'conquer',
      refType: 'submission',
      refId: sid,
    })
    await db.insert(schema.userWordStats).values([
      { userId: uid, word: '-zbcase', readCount: 2, scoreSum: 100 },
      { userId: uid, word: 'zbcase', readCount: 1, scoreSum: 50 },
      { userId: uid, word: 'zb503stale', readCount: 99, scoreSum: 10 },
    ])

    const report = await auditDataConsistency({ userId: uid })
    expect(report.counts.word_stats_mismatch).toBe(1)
    expect(report.counts.cookie_balance_mismatch).toBe(1)
    expect(report.issues.find((i) => i.kind === 'word_stats_mismatch')?.detail).toContain('重复归一=')
    const repaired = await repairDataForUser(uid)
    expect(repaired.actions.map((a) => a.kind).sort()).toEqual(['cookie_balance_mismatch', 'word_stats_mismatch'])
    expect(repaired.after.ok).toBe(true)
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, uid))
    expect(u?.cookies).toBe(5)
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))).toHaveLength(1)
    const stats = await db.select().from(schema.userWordStats).where(eq(schema.userWordStats.userId, uid))
    expect(stats.some((r: any) => r.word === 'zb503stale' || r.word === '-zbcase' || r.word === 'zbcase')).toBe(false)
    expect(stats.length).toBeGreaterThan(0)

    const repeat = await repairDataForUser(uid)
    expect(repeat.actions).toEqual([])
    expect(repeat.after.ok).toBe(true)
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))).toHaveLength(1)
    expect(await db.select().from(schema.userWordStats).where(eq(schema.userWordStats.userId, uid))).toHaveLength(stats.length)
  })

  it('按精确 submissionId 只修复目标提交，不触碰同用户另一条未领饼干', async () => {
    const uid = await makeUser('submission')
    const target = await addSubmission(uid, { cookiesEarned: 10, wordScores: null })
    const sibling = await addSubmission(uid, { cookiesEarned: 20, wordScores: null })
    const before = await auditDataConsistency({ submissionId: target })
    expect(before.counts.confirmed_cookie_unclaimed).toBe(1)
    const repaired = await repairDataForSubmission(target)
    expect(repaired.after.ok).toBe(true)
    const all = await auditDataConsistency({ userId: uid })
    expect(all.counts.confirmed_cookie_unclaimed).toBe(1)
    expect(all.issues[0]?.submissionId).toBe(sibling)
    const second = await repairDataForSubmission(sibling)
    expect(second.after.ok).toBe(true)
    expect((await auditDataConsistency({ userId: uid })).ok).toBe(true)
    expect(await db.select().from(schema.cookieLedger).where(eq(schema.cookieLedger.userId, uid))).toHaveLength(2)
  })
})
