import { createHash, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import {
  participationIdOf,
  plainWordsOf,
  lexicalWordsOf,
  dayKey,
} from '@jushuo/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * ⭐ 确认流程的真实 MySQL 回归测试（默认跳过）。
 *
 * 运行：`RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/confirm.integration.test.ts`
 *
 * 只使用带 `zb488it-` 前缀的专用测试用户 + 一条随机句子，结束只删除这些用户、
 * 测试句及其精确产生的行；不清库、不改表结构、不能指向生产库。
 * 自然触发失败的用例通过 INT 溢出制造指定步骤的错误，验证整个确认事务回滚，
 * 再清除故障条件重试。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('confirmSubmission · 真实数据库事务回归', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let confirmSubmission: typeof import('./confirm').confirmSubmission
  let settle: typeof import('./settle').settle
  let repairConfirmedSubmission: typeof import('./sweep').repairConfirmedSubmission
  let ensurePendingParticipation: typeof import('./participations').ensurePendingParticipation
  let challengeStats: typeof import('./submission').challengeStats
  let getTotalConquered: typeof import('./conquest').getTotalConquered
  let listUsers: typeof import('./user-list').listUsers
  let listNotifications: typeof import('./notifications').listNotifications
  let rebuildParticipations: typeof import('./participations').rebuildParticipations
  let article: any
  const articleIds: string[] = []
  const userIds: number[] = []
  let tokenCount = 0
  let tokenKeys: string[] = []

  async function cleanupUser(uid: number) {
    const {
      cookieLedger, energyLedger, participations, pointLedger,
      notifications, submissions, userWordStats, users,
    } = schema
    await db.update(participations).set({ bestSubmissionId: null, pendingSubmissionId: null }).where(eq(participations.userId, uid))
    await db.delete(userWordStats).where(eq(userWordStats.userId, uid))
    await db.delete(cookieLedger).where(eq(cookieLedger.userId, uid))
    await db.delete(pointLedger).where(eq(pointLedger.userId, uid))
    await db.delete(energyLedger).where(eq(energyLedger.userId, uid))
    await db.delete(notifications).where(eq(notifications.recipientId, uid))
    await db.delete(notifications).where(eq(notifications.actorId, uid))
    await db.delete(submissions).where(eq(submissions.userId, uid))
    await db.delete(participations).where(eq(participations.userId, uid))
    await db.delete(users).where(eq(users.id, uid))
  }

  async function makeUser(label: string): Promise<number> {
    const openid = `zb488it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [inserted] = await db.insert(schema.users).values({
      openid,
      nickname: `B488 integration ${label}`,
      level: 1,
    }).$returningId()
    const uid = inserted!.id
    userIds.push(uid)
    return uid
  }

  async function makeArticle(): Promise<any> {
    /** ⭐ 每个测试场景可建独立句子，避免真实句子 / 前序用例的参与记录干扰名次 */
    const text = `Integration check ${randomBytes(6).toString('hex')} for confirm flows.`
    const id = createHash('sha256').update(text).digest('hex').slice(0, 16)
    await db.insert(schema.articles).values({ id, text, difficulty: 'C2' })
    const [a] = await db.select().from(schema.articles).where(eq(schema.articles.id, id)).limit(1)
    if (!a) throw new Error('RUN_DB_INTEGRATION 无法创建测试句子')
    articleIds.push(id)
    return a
  }

  async function addSubmission(uid: number, score: number, prefix = 'zb488it') {
    const id = (prefix + randomBytes(6).toString('hex')).slice(0, 16)
    const attemptId = ('a' + randomBytes(7).toString('hex')).slice(0, 32)
    const words = plainWordsOf(article.text ?? '').filter((t: string) => /[A-Za-z]/.test(t))
    const wordScores = words.map((word: string, i: number) => ({
      word,
      score: i === 0 ? 50 : 90,
      dp: 'none',
      badPhones: i === 0 ? ['T'] : [],
    }))
    await db.insert(schema.submissions).values({
      id,
      userId: uid,
      articleId: article.id,
      participationId: participationIdOf(uid, article.id),
      status: 'scored',
      score: score.toFixed(5),
      attemptId,
      wordScores: JSON.stringify(wordScores),
      scoredAt: new Date(),
      createdAt: new Date(),
    })
    await ensurePendingParticipation(db, uid, article.id, id)
    return { id, wordCount: words.length }
  }

  async function expectRolledBack(uid: number, sid: string) {
    const { cookieLedger, participations, pointLedger, submissions, userWordStats, users } = schema
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, sid))
    expect(sub?.confirmedAt).toBeNull()
    expect(sub?.cookiesEarned).toBeNull()
    expect(sub?.pointsEarned).toBeNull()
    expect(sub?.streakDelta).toBeNull()
    const [u] = await db.select().from(users).where(eq(users.id, uid))
    expect(u?.streakDays).toBe(0)
    expect(u?.cookies).toBe(0)
    expect(u?.level).toBe(1)
    const [p] = await db.select().from(participations).where(and(eq(participations.userId, uid), eq(participations.articleId, article.id)))
    expect(p?.pendingSubmissionId).toBe(sid)
    expect(p?.bestSubmissionId).toBeNull()
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(0)
    expect(await db.select().from(pointLedger).where(eq(pointLedger.userId, uid))).toHaveLength(0)
    expect(await db.select().from(userWordStats).where(eq(userWordStats.userId, uid))).toHaveLength(0)
  }

  async function expectConfirmedOnce(uid: number) {
    const { cookieLedger, participations, pointLedger, submissions, userWordStats, users } = schema
    const rows = await db.select().from(submissions).where(eq(submissions.userId, uid))
    expect(rows.every((r: any) => r.confirmedAt !== null && r.cookiesEarned !== null && r.pointsEarned !== null)).toBe(true)
    const [u] = await db.select().from(users).where(eq(users.id, uid))
    expect(u?.level).toBe(2)
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(rows.length)
    expect(await db.select().from(pointLedger).where(eq(pointLedger.userId, uid))).toHaveLength(rows.length)
    const stats = await db.select().from(userWordStats).where(eq(userWordStats.userId, uid))
    expect(stats.reduce((n: number, r: any) => n + r.readCount, 0)).toBe(rows.length * tokenCount)
    const [p] = await db.select().from(participations).where(and(eq(participations.userId, uid), eq(participations.articleId, article.id)))
    expect(p?.pendingSubmissionId).toBeNull()
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    confirmSubmission = (await import('./confirm')).confirmSubmission
    settle = (await import('./settle')).settle
    repairConfirmedSubmission = (await import('./sweep')).repairConfirmedSubmission
    ensurePendingParticipation = (await import('./participations')).ensurePendingParticipation
    challengeStats = (await import('./submission')).challengeStats
    getTotalConquered = (await import('./conquest')).getTotalConquered
    listUsers = (await import('./user-list')).listUsers
    listNotifications = (await import('./notifications')).listNotifications
    rebuildParticipations = (await import('./participations')).rebuildParticipations
    article = await makeArticle()
    const occurrences = lexicalWordsOf(article.text ?? '')
    tokenCount = occurrences.length
    tokenKeys = [...new Set(occurrences.map((o: { word: string }) => o.word).filter(Boolean))] as string[]
    if (tokenCount === 0) throw new Error('测试句子没有英文词')
  })

  afterAll(async () => {
    for (const uid of [...userIds].reverse()) await cleanupUser(uid)
    for (const id of articleIds) await db.delete(schema.articles).where(eq(schema.articles.id, id))
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('首次确认完整结算；重复确认不再新增任何账本或统计', async () => {
    const uid = await makeUser('basic')
    const { id, wordCount } = await addSubmission(uid, 88.5)
    const r1 = await confirmSubmission(uid, id)
    expect(r1?.confirmed).toBe(true)
    expect(r1?.claimed ?? 0).toBeGreaterThan(0)
    expect(r1?.points.earned ?? 0).toBeGreaterThan(0)

    const { cookieLedger, participations, pointLedger, submissions, userWordStats } = schema
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, id))
    expect(sub?.confirmedAt).not.toBeNull()
    const [p] = await db.select().from(participations).where(and(eq(participations.userId, uid), eq(participations.articleId, article.id)))
    expect(p?.bestSubmissionId).toBe(id)
    expect(p?.pendingSubmissionId).toBeNull()
    expect(p?.attempts).toBe(1)
    const stats1 = await db.select().from(userWordStats).where(eq(userWordStats.userId, uid))
    expect(stats1.reduce((n: number, r: any) => n + r.readCount, 0)).toBe(wordCount)

    const r2 = await confirmSubmission(uid, id)
    expect(r2?.confirmed).toBe(true)
    expect(r2?.claimed).toBe(0)
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(1)
    expect(await db.select().from(pointLedger).where(eq(pointLedger.userId, uid))).toHaveLength(1)
    const stats2 = await db.select().from(userWordStats).where(eq(userWordStats.userId, uid))
    expect(stats2.map((r: any) => [r.word, r.readCount, r.scoreSum]).sort()).toEqual(stats1.map((r: any) => [r.word, r.readCount, r.scoreSum]).sort())
  })

  it('同一提交并发只结算一次；同一句不同提交并发时 pending 归最新一条且不被旧确认误清', async () => {
    const uid = await makeUser('concurrent')
    const first = await addSubmission(uid, 88.5)
    await confirmSubmission(uid, first.id)

    const second = await addSubmission(uid, 95)
    const [a, b] = await Promise.all([confirmSubmission(uid, second.id), confirmSubmission(uid, second.id)])
    expect(a?.confirmed && b?.confirmed).toBe(true)
    const { cookieLedger, pointLedger, participations } = schema
    expect(a!.claimed + b!.claimed).toBe(10)
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(2)
    expect(await db.select().from(pointLedger).where(eq(pointLedger.userId, uid))).toHaveLength(2)

    const older = await addSubmission(uid, 60)
    const newer = await addSubmission(uid, 65)
    const [olderRes, newerRes] = await Promise.all([
      confirmSubmission(uid, older.id),
      confirmSubmission(uid, newer.id),
    ])
    expect(olderRes?.confirmed && newerRes?.confirmed).toBe(true)
    for (const sid of [older.id, newer.id]) {
      const [s] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, sid))
      expect(s?.confirmedAt).not.toBeNull()
    }
    const [p] = await db.select().from(participations).where(and(eq(participations.userId, uid), eq(participations.articleId, article.id)))
    expect(p?.pendingSubmissionId).toBeNull()
    expect(p?.attempts).toBe(4)
  })

  it('旧版半确认状态（已写 confirmed_at、pending 仍指本条、统计被污染）在重试时补齐并清理', async () => {
    const uid = await makeUser('recover')
    const { id } = await addSubmission(uid, 99)
    const { cookieLedger, participations, submissions, userWordStats } = schema
    await db.update(submissions).set({ confirmedAt: new Date() }).where(eq(submissions.id, id))
    await db.insert(userWordStats).values({ userId: uid, word: 'zb488bogus', readCount: 99, scoreSum: 1 })
    const before = await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))
    const res = await confirmSubmission(uid, id)
    expect(res?.confirmed).toBe(true)
    expect(res?.claimed ?? 0).toBeGreaterThan(0)
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(before.length + 1)
    const stats = await db.select().from(userWordStats).where(eq(userWordStats.userId, uid))
    expect(stats.some((r: any) => r.word === 'zb488bogus')).toBe(false)
    expect(stats.reduce((n: number, r: any) => n + r.readCount, 0)).toBe(tokenCount)
    const [p] = await db.select().from(participations).where(and(eq(participations.userId, uid), eq(participations.articleId, article.id)))
    expect(p?.pendingSubmissionId).toBeNull()
  })

  it('连战/领饼干/单词统计任一步抛错都回滚整笔确认，修复条件后重试只生效一次', async () => {
    const { participations, submissions, users, userWordStats } = schema

    // 1) recordRead 更新连战时溢出失败 —— confirmed_at 已先写过。
    {
      const uid = await makeUser('fail-streak')
      const { id } = await addSubmission(uid, 88.5)
      await db.update(users).set({
        streakDays: 2147483647,
        streakBest: 2147483647,
        lastReadDate: dayKey(new Date(Date.now() - 86400000)),
      }).where(eq(users.id, uid))
      await expect(confirmSubmission(uid, id)).rejects.toThrow()
      await db.update(users).set({ streakDays: 0, streakBest: 0, lastReadDate: null }).where(eq(users.id, uid))
      await expectRolledBack(uid, id)
      expect((await confirmSubmission(uid, id))?.confirmed).toBe(true)
      await expectConfirmedOnce(uid)
    }

    // 2) claimCookies 加余额时溢出失败 —— 结算快照/积分/连战已经写过。
    {
      const uid = await makeUser('fail-cookie')
      const { id } = await addSubmission(uid, 88.5)
      await db.update(users).set({ cookies: 2147483647 }).where(eq(users.id, uid))
      await expect(confirmSubmission(uid, id)).rejects.toThrow()
      await db.update(users).set({ cookies: 0 }).where(eq(users.id, uid))
      await expectRolledBack(uid, id)
      expect((await confirmSubmission(uid, id))?.confirmed).toBe(true)
      await expectConfirmedOnce(uid)
    }

    // 3) user_word_stats 增量更新时溢出失败 —— 参与统计和 pending 清除已经做过。
    {
      const uid = await makeUser('fail-words')
      const { id } = await addSubmission(uid, 88.5)
      for (const word of tokenKeys) {
        await db.insert(userWordStats).values({ userId: uid, word, readCount: 2147483647, scoreSum: 1 })
      }
      await expect(confirmSubmission(uid, id)).rejects.toThrow()
      await db.delete(userWordStats).where(eq(userWordStats.userId, uid))
      await expectRolledBack(uid, id)
      expect((await confirmSubmission(uid, id))?.confirmed).toBe(true)
      await expectConfirmedOnce(uid)
    }
  })

  it('sweep 的单条补偿：结算已落快照但没领饼干时，下轮补偿只补领且不重复结算', async () => {
    const uid = await makeUser('sweep-claim')
    const { id } = await addSubmission(uid, 88.5)
    const { cookieLedger, pointLedger, submissions } = schema

    // 模拟旧版本：confirmed_at 已经写好，settle 已写快照并发了积分/连战，
    // 但进程死在 claimCookies 之前 —— cookies_earned 有值，cookie_ledger 为空。
    await db.update(submissions).set({ confirmedAt: new Date() }).where(eq(submissions.id, id))
    await settle(uid, id)
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(0)
    const [snapshot] = await db.select().from(submissions).where(eq(submissions.id, id))
    expect(snapshot?.cookiesEarned ?? 0).toBeGreaterThan(0)

    const repaired = await repairConfirmedSubmission(uid, id)
    expect(repaired).toEqual({ settled: false, claimed: snapshot?.cookiesEarned })
    expect(await db.select().from(cookieLedger).where(eq(cookieLedger.userId, uid))).toHaveLength(1)
    expect(await db.select().from(pointLedger).where(eq(pointLedger.userId, uid))).toHaveLength(1)

    // 再跑一次：两个数都为 0，证明补偿本身幂等。
    await expect(repairConfirmedSubmission(uid, id)).resolves.toEqual({ settled: false, claimed: 0 })
  })

  it('未确认成绩不算挑战/参与次数：四个读出口都只在确认后增加', async () => {
    const uid = await makeUser('counts')
    const { participations, submissions } = schema
    const pending = await addSubmission(uid, 80)
    const participationWhere = and(eq(participations.userId, uid), eq(participations.articleId, article.id))

    const [pPending] = await db.select().from(participations).where(participationWhere)
    expect(pPending?.pendingSubmissionId).toBe(pending.id)
    expect(pPending?.attempts).toBe(0)
    await expect(challengeStats(uid)).resolves.toEqual({ challengedCount: 0, challengedRounds: 0 })
    expect(await getTotalConquered(uid)).toBe(0)
    const beforeUser = (await listUsers({ sort: 'joined', limit: 100 })).find((u) => u.id === uid)
    expect(beforeUser?.conqueredCount).toBe(0)
    expect(beforeUser?.challengedRounds).toBe(0)

    // 确认后四个出口一起 +1。
    expect((await confirmSubmission(uid, pending.id))?.confirmed).toBe(true)
    const [pConfirmed] = await db.select().from(participations).where(participationWhere)
    expect(pConfirmed?.attempts).toBe(1)
    await expect(challengeStats(uid)).resolves.toEqual({ challengedCount: 1, challengedRounds: 1 })
    expect(await getTotalConquered(uid)).toBe(1)
    const afterUser = (await listUsers({ sort: 'joined', limit: 100 })).find((u) => u.id === uid)
    expect(afterUser?.conqueredCount).toBe(1)
    expect(afterUser?.challengedRounds).toBe(1)

    // 再出一把分但不确认：挑战/参与数保持 1，参与行仍带着新的 pending 指针。
    const pendingAgain = await addSubmission(uid, 70)
    const [pWaiting] = await db.select().from(participations).where(participationWhere)
    expect(pWaiting?.attempts).toBe(1)
    expect(pWaiting?.pendingSubmissionId).toBe(pendingAgain.id)
    await expect(challengeStats(uid)).resolves.toEqual({ challengedCount: 1, challengedRounds: 1 })
    expect(await getTotalConquered(uid)).toBe(1)
    const waitingUser = (await listUsers({ sort: 'joined', limit: 100 })).find((u) => u.id === uid)
    expect(waitingUser?.conqueredCount).toBe(1)
    expect(waitingUser?.challengedRounds).toBe(1)
    const [unconfirmed] = await db.select().from(submissions).where(eq(submissions.id, pendingAgain.id))
    expect(unconfirmed?.confirmedAt).toBeNull()

    // 同一套重算逻辑跑重建对账：该测试用户的 attempt 口径与已确认数一致。
    const check = await rebuildParticipations({ check: true })
    expect(check.mismatches.filter((m) => m.userId === uid)).toEqual([])
  })

  it('反超通知：只通知被顶掉新名次的那一位，带名次快照；每次新的反超都再发', async () => {
    const sharedArticle = article
    article = await makeArticle()
    const top = await makeUser('overtake-top')
    const a = await makeUser('overtake-a')
    const b = await makeUser('overtake-b')

    const topSub = await addSubmission(top, 95)
    await confirmSubmission(top, topSub.id)
    const aSub = await addSubmission(a, 85)
    await confirmSubmission(a, aSub.id)
    const bSub = await addSubmission(b, 90)
    const bRes = await confirmSubmission(b, bSub.id)
    expect(bRes?.rank).toBe(2)

    const overtakeRows = (uid: number) =>
      db
        .select()
        .from(schema.notifications)
        .where(
          and(
            eq(schema.notifications.kind, 'overtake'),
            eq(schema.notifications.recipientId, uid),
          ),
        )

    /** A 原第 2 → 现第 3：只给 A 一条，原第 1 不受影响 */
    expect(await overtakeRows(top)).toHaveLength(0)
    const rowsForA = await overtakeRows(a)
    expect(rowsForA).toHaveLength(1)
    expect(rowsForA[0]).toMatchObject({
      recipientId: a,
      actorId: b,
      articleId: article.id,
      targetKey: bSub.id,
      rankSnapshot: 3,
      readAt: null,
    })

    const list = await listNotifications(a, null, 20)
    expect(list.items[0]).toMatchObject({
      kind: 'overtake',
      actionText: ' 超越了你的朗读，你目前位列第3名',
      link: { type: 'article', articleId: article.id },
      articleId: article.id,
      articleText: article.text,
      system: false,
    })
    expect(list.items[0]?.actor?.id).toBe(b)

    /** 同一提交重复确认：幂等，不再多一条 */
    await confirmSubmission(b, bSub.id)
    expect(await overtakeRows(a)).toHaveLength(1)

    /** A 用新成绩反超到第 1（B 掉到第 3）：新一轮反超由 A 触发，通知原第 1 的 top */
    const aBetter = await addSubmission(a, 99)
    const aRes = await confirmSubmission(a, aBetter.id)
    expect(aRes?.rank).toBe(1)
    expect(await overtakeRows(top)).toHaveLength(1)
    expect((await overtakeRows(top))[0]).toMatchObject({
      actorId: a,
      targetKey: aBetter.id,
      rankSnapshot: 2,
    })

    /** B 再用新成绩反超到第 1：A 再次被 B 顶到第 2，收到第二条（不同 targetKey） */
    const bBetter = await addSubmission(b, 100)
    const bRes2 = await confirmSubmission(b, bBetter.id)
    expect(bRes2?.rank).toBe(1)
    const rowsForA2 = await overtakeRows(a)
    expect(rowsForA2).toHaveLength(2)
    expect(rowsForA2.map((r: any) => r.targetKey).sort()).toEqual([bBetter.id, bSub.id].sort())
    expect(rowsForA2.map((r: any) => r.rankSnapshot).sort((x: number, y: number) => x - y)).toEqual([2, 3])
    article = sharedArticle
  })
})
