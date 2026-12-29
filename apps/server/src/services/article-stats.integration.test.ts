import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * 文章曝光/阅读与行为事件的真实 MySQL 原子性回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/article-stats.integration.test.ts
 * 只用 `zb495it-` 测试用户和独立复制出来的测试文章，结束只删这些 id 对应的数据。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('article stats · 真实数据库原子写入', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let recordViews: typeof import('./article-views').recordArticleViews
  let recordEvents: typeof import('./article-events').recordArticleEvents
  const userIds: number[] = []
  let articleId = ''

  async function makeUser(label: string) {
    const openid = `zb495it-${Date.now()}-${label}-${randomBytes(3).toString('hex')}`.slice(0, 64)
    const [ins] = await db.insert(schema.users).values({ openid, nickname: `B495 ${label}` }).$returningId()
    const uid = ins!.id
    userIds.push(uid)
    return uid
  }

  async function viewRow(uid: number) {
    const [row] = await db
      .select()
      .from(schema.articleViews)
      .where(and(eq(schema.articleViews.userId, uid), eq(schema.articleViews.articleId, articleId)))
    return row
  }

  async function readNotifications(recipientId: number, actorId: number) {
    return db
      .select()
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.recipientId, recipientId),
          eq(schema.notifications.actorId, actorId),
          eq(schema.notifications.kind, 'read'),
          eq(schema.notifications.articleId, articleId),
        ),
      )
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    recordViews = (await import('./article-views')).recordArticleViews
    recordEvents = (await import('./article-events')).recordArticleEvents

    const [source] = await db.select().from(schema.articles).limit(1)
    if (!source) throw new Error('RUN_DB_INTEGRATION 需要数据库至少有一条 articles 测试句子')
    articleId = ('zb495' + randomBytes(5).toString('hex')).slice(0, 16)
    await db.insert(schema.articles).values({
      ...source,
      id: articleId,
      text: source.text + ' [B495 integration test]',
      playCount: 0,
    })
  })

  afterAll(async () => {
    if (articleId) {
      await db.delete(schema.notifications).where(eq(schema.notifications.articleId, articleId))
    }
    if (userIds.length > 0) {
      for (const uid of userIds) {
        await db.delete(schema.articleViews).where(eq(schema.articleViews.userId, uid))
        await db.delete(schema.articleEvents).where(eq(schema.articleEvents.userId, uid))
        await db.delete(schema.userFollows).where(eq(schema.userFollows.followerId, uid))
        await db.delete(schema.userFollows).where(eq(schema.userFollows.followeeId, uid))
        await db.delete(schema.notifications).where(eq(schema.notifications.recipientId, uid))
        await db.delete(schema.notifications).where(eq(schema.notifications.actorId, uid))
      }
    }
    if (articleId) await db.delete(schema.articles).where(eq(schema.articles.id, articleId))
    for (const uid of [...userIds].reverse()) await db.delete(schema.users).where(eq(schema.users.id, uid))
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('重复曝光不重置；同批重复读完不丢计数与最好成绩；首次读完只通知一次', async () => {
    const author = await makeUser('author')
    const follower = await makeUser('follower')
    await db.insert(schema.userFollows).values({ followerId: follower, followeeId: author })

    expect(await recordViews(author, [{ articleId }, { articleId }])).toBe(2)
    let row = await viewRow(author)
    expect(row?.impressions).toBe(2)
    expect(row?.readCount).toBe(0)
    expect(await readNotifications(follower, author)).toHaveLength(0)

    expect(
      await recordViews(author, [
        { articleId, score: 80 },
        { articleId, score: 92 },
        { articleId, score: 70 },
      ]),
    ).toBe(3)
    row = await viewRow(author)
    expect(row?.impressions).toBe(5)
    expect(row?.readCount).toBe(3)
    expect(row?.bestScore).toBe(92)
    expect(row?.lastScore).toBe(70)
    expect(row?.intervalDays).toBe(3) // 1 天，90+ → 3 天，70 保持 3 天
    expect(await readNotifications(follower, author)).toHaveLength(1)

    await recordViews(author, [{ articleId, score: 95 }])
    row = await viewRow(author)
    expect(row?.impressions).toBe(6)
    expect(row?.readCount).toBe(4)
    expect(row?.bestScore).toBe(95)
    expect(await readNotifications(follower, author)).toHaveLength(1)
  })

  it('同一用户并发上报不丢增量：每次事件都生效', async () => {
    const uid = await makeUser('concurrent-views')
    await Promise.all([
      recordViews(uid, [{ articleId }, { articleId, score: 88 }]),
      recordViews(uid, [{ articleId, score: 95 }, { articleId }]),
    ])
    const row = await viewRow(uid)
    expect(row?.impressions).toBe(4)
    expect(row?.readCount).toBe(2)
    expect(row?.bestScore).toBe(95)
    expect([88, 95]).toContain(Number(row?.lastScore))
  })

  it('事件行/个人行为聚合/全站播放量在同一事务；并发播放不丢；失败全部回滚', async () => {
    const uid = await makeUser('events')
    const initialArticle = (await db.select().from(schema.articles).where(eq(schema.articles.id, articleId)))[0]
    expect(initialArticle?.playCount).toBe(0)

    expect(
      await recordEvents(uid, [
        { articleId, kind: 'play' },
        { articleId, kind: 'play' },
        { articleId, kind: 'complete' },
        { articleId, kind: 'pause', ms: 1200 },
        { articleId, kind: 'skip', ms: 500 },
      ]),
    ).toBe(5)
    let row = await viewRow(uid)
    expect(row?.impressions).toBe(1)
    expect(row?.playCount).toBe(2)
    expect(row?.playMs).toBe(1200)
    expect(row?.dwellMs).toBe(500)
    expect(row?.lastPlayAt).not.toBeNull()
    let articleRow = (await db.select().from(schema.articles).where(eq(schema.articles.id, articleId)))[0]
    expect(articleRow?.playCount).toBe(2)

    await Promise.all([
      recordEvents(uid, [{ articleId, kind: 'play' }, { articleId, kind: 'pause', ms: 300 }]),
      recordEvents(uid, [{ articleId, kind: 'play' }, { articleId, kind: 'skip', ms: 200 }]),
    ])
    row = await viewRow(uid)
    expect(row?.playCount).toBe(4)
    expect(row?.playMs).toBe(1500)
    expect(row?.dwellMs).toBe(700)
    articleRow = (await db.select().from(schema.articles).where(eq(schema.articles.id, articleId)))[0]
    expect(articleRow?.playCount).toBe(4)
    const eventsBefore = await db.select().from(schema.articleEvents).where(eq(schema.articleEvents.userId, uid))
    expect(eventsBefore).toHaveLength(9)

    // 注入故障：个人累计播放数一开始就是 INT_MAX，再加 1 会溢出。
    const broken = await makeUser('events-rollback')
    await db.insert(schema.articleViews).values({
      userId: broken,
      articleId,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      impressions: 1,
      playCount: 2147483647,
      playMs: 0,
      dwellMs: 0,
    })
    await expect(recordEvents(broken, [{ articleId, kind: 'play' }])).rejects.toThrow()
    expect(await db.select().from(schema.articleEvents).where(eq(schema.articleEvents.userId, broken))).toHaveLength(0)
    const [brokenView] = await db
      .select()
      .from(schema.articleViews)
      .where(and(eq(schema.articleViews.userId, broken), eq(schema.articleViews.articleId, articleId)))
    expect(brokenView?.playCount).toBe(2147483647)
    const afterFailureArticle = (await db.select().from(schema.articles).where(eq(schema.articles.id, articleId)))[0]
    expect(afterFailureArticle?.playCount).toBe(4)
  })
})
