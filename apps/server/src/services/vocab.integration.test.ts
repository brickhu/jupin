import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * 生词复习场次 / 防重复计分的真实 MySQL 回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/vocab.integration.test.ts
 * 只创建带 `zb490it-` 前缀的测试用户并清理这些用户及其数据；不清库、不改表结构。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('vocab 复习场次 · 真实数据库回归', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let reviewSession: typeof import('./vocab').reviewSession
  let reviewVocabWord: typeof import('./vocab').reviewVocabWord
  let settle: typeof import('./vocab').settleVocabReviewSession
  let words: string[] = []
  const userIds: number[] = []

  async function makeUser(label: string) {
    const openid = `zb490it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [ins] = await db.insert(schema.users).values({ openid, nickname: `B490 ${label}` }).$returningId()
    const uid = ins!.id
    userIds.push(uid)
    return uid
  }

  async function addVocab(uid: number, word: string, now: Date) {
    await db.insert(schema.vocabWords).values({
      userId: uid,
      word,
      headword: word,
      dueAt: new Date(now.getTime() - 60_000),
    })
    const [row] = await db.select().from(schema.vocabWords).where(and(eq(schema.vocabWords.userId, uid), eq(schema.vocabWords.word, word)))
    return row!
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    const mod = await import('./vocab')
    reviewSession = mod.reviewSession
    reviewVocabWord = mod.reviewVocabWord
    settle = mod.settleVocabReviewSession
    const entries = await db.select({ word: schema.dictEntries.word }).from(schema.dictEntries).limit(2)
    if (entries.length < 2) throw new Error('RUN_DB_INTEGRATION 需要 dict_entries 至少有 2 个词')
    words = entries.map((e: any) => e.word)
  })

  afterAll(async () => {
    for (const uid of [...userIds].reverse()) {
      await db.delete(schema.pointLedger).where(eq(schema.pointLedger.userId, uid))
      await db.delete(schema.vocabReviewSessions).where(eq(schema.vocabReviewSessions.userId, uid))
      await db.delete(schema.vocabWords).where(eq(schema.vocabWords.userId, uid))
      await db.delete(schema.users).where(eq(schema.users.id, uid))
    }
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('自造场次无效；同一词在两场并发也只能成功一次；结算只认本场卡片', async () => {
    const uid = await makeUser('exploit')
    const now = new Date()
    const word1 = words[0]!
    const word2 = words[1]!
    const vocabRow1 = await addVocab(uid, word1, now)

    const s1 = await reviewSession(uid, now)
    const s2 = await reviewSession(uid, now)
    expect(s1.sessionId).not.toBe(s2.sessionId)
    expect(s1.cards.some((c: any) => c.word === word1)).toBe(true)

    // 发卡之后才加进词库的词，不属于旧场次。
    await addVocab(uid, word2, now)
    await expect(reviewVocabWord(uid, word2, {
      chosen: word2, attemptId: 'b490-wrong-session', sessionId: s1.sessionId,
    }, now)).rejects.toMatchObject({ code: 'REVIEW_SESSION_INVALID' })

    // 完全自造的 sessionId 不得作答。
    await expect(reviewVocabWord(uid, word1, {
      chosen: word1, attemptId: 'b490-forged', sessionId: randomUUID(),
    }, now)).rejects.toMatchObject({ code: 'REVIEW_SESSION_INVALID' })

    // 两场同时答同一个到期词：同一生词行的锁让后到者看到 dueAt 已推到未来而失败。
    const attempts = [
      { session: s1, attemptId: 'b490-concurrent-a' },
      { session: s2, attemptId: 'b490-concurrent-b' },
    ]
    const settled = await Promise.allSettled(attempts.map((a) =>
      reviewVocabWord(uid, word1, { chosen: word1, attemptId: a.attemptId, sessionId: a.session.sessionId }, now),
    ))
    const ok = settled.findIndex((r) => r.status === 'fulfilled')
    const bad = ok === 0 ? 1 : 0
    expect(ok).toBeGreaterThanOrEqual(0)
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const loser = settled[bad] as PromiseRejectedResult
    expect(loser.reason).toMatchObject({ code: 'REVIEW_WORD_NOT_DUE' })
    const winner = attempts[ok]!
    const losing = attempts[bad]!

    // 同 attemptId 重试回放原结果，不再推进曲线。
    const replay = await reviewVocabWord(uid, word1, {
      chosen: word1, attemptId: winner.attemptId, sessionId: winner.session.sessionId,
    }, now)
    expect(replay?.correct).toBe(true)
    const [afterReplay] = await db.select().from(schema.vocabWords).where(eq(schema.vocabWords.id, vocabRow1.id))
    const reviewRows = await db.select().from(schema.vocabReviews).where(eq(schema.vocabReviews.userId, uid))
    expect(reviewRows).toHaveLength(1)

    // 同场同卡换 attemptId 不能再答。
    await expect(reviewVocabWord(uid, word1, {
      chosen: word1, attemptId: 'b490-second-attempt', sessionId: winner.session.sessionId,
    }, now)).rejects.toMatchObject({ code: 'REVIEW_ALREADY_ANSWERED' })

    // 给失败场次伪造一条 correct 的流水：结算仍必须只看本场实际发出的卡片（0 分）。
    await db.insert(schema.vocabReviews).values({
      userId: uid,
      vocabId: vocabRow1.id,
      word: word1,
      attemptId: 'b490-forged-review',
      sessionId: losing.session.sessionId,
      correct: true,
      wasDue: true,
      quality: 5,
      intervalBefore: 0,
      intervalAfter: 1,
      easeAfter: 250,
      reward: 0,
    })

    const wonSettle = await settle(uid, winner.session.sessionId, now)
    expect(wonSettle?.pointsEarned).toBe(2)
    expect(wonSettle?.correctWords).toBe(1)
    expect(wonSettle?.totalWords).toBe(1)
    // 重复结算同场幂等。
    expect((await settle(uid, winner.session.sessionId, now))?.pointsEarned).toBe(2)
    const lostSettle = await settle(uid, losing.session.sessionId, now)
    expect(lostSettle?.pointsEarned).toBe(0)
    expect(lostSettle?.correctWords).toBe(0)
    expect(lostSettle?.totalWords).toBe(0)
    expect(await db.select().from(schema.pointLedger).where(eq(schema.pointLedger.userId, uid))).toHaveLength(1)

    // 结算后的场次不能再提交答题（即使该词还没答过）。
    await expect(reviewVocabWord(uid, word2, {
      chosen: word2, attemptId: 'b490-after-settle', sessionId: winner.session.sessionId,
    }, now)).rejects.toMatchObject({ code: 'REVIEW_SESSION_INVALID' })
  })

  it('过期场次拒绝答题；关闭/未知场次也不能拿来结算', async () => {
    const uid = await makeUser('expiry')
    const now = new Date()
    const word = words[0]!
    await addVocab(uid, word, now)
    const session = await reviewSession(uid, now)
    const late = new Date(now.getTime() + 25 * 60 * 60 * 1000)
    await expect(reviewVocabWord(uid, word, {
      chosen: word, attemptId: 'b490-late', sessionId: session.sessionId,
    }, late)).rejects.toMatchObject({ code: 'REVIEW_SESSION_INVALID' })
    expect(await settle(uid, 'b490-not-a-session', now)).toBeNull()
  })
})
