import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const ROUTES = read('./notifications.ts')
const SERVICE = read('../services/notifications.ts')
const SCHEMA = read('../db/schema.ts')
const MIGRATION = read('../../drizzle/0101_lying_doomsday.sql')
const INDEX = read('../index.ts')
const LIKES = read('../services/participation-likes.ts')
const FOLLOWS = read('../services/follows.ts')
const VIEWS = read('../services/article-views.ts')

/**
 * ⭐ 站内通知（prd §7.13，2026-12-27）：
 *   点赞 → 参与记录主人；新关注 → 被关注者；首次读完 → 当时的粉丝。
 *   三种通知幂等去重、排除自己、只给收件人自己看。
 */
describe('通知中心 API', () => {
  it('挂在鉴权的 /api/user/notifications 下：列表 / 未读数 / 标已读', () => {
    expect(INDEX).toContain("app.route('/api/user/notifications', notificationsRoutes)")
    expect(ROUTES).toContain("method: 'get'")
    expect(ROUTES).toContain("path: '/'")
    expect(ROUTES).toContain("path: '/unread-count'")
    expect(ROUTES).toContain("method: 'post'")
    expect(ROUTES).toContain("path: '/read'")
    expect(ROUTES.match(/security: \[\{ userToken: \[\] \}\]/g)?.length).toBe(3)
  })

  it('列表带未读数 + 游标；标已读只接 ids 或 all，缺了回 400', () => {
    expect(ROUTES).toContain('listNotifications(userId, cursor, limit)')
    expect(ROUTES).toContain('countUnreadNotifications(c.get(\'userId\'))')
    expect(ROUTES).toContain('markNotificationsRead(userId, { all: body.all === true, ids })')
    expect(ROUTES).toContain("if (body.all !== true && ids.length === 0)")
    expect(ROUTES).toContain("error: '缺 ids 或 all'")
  })

  it('收件人只来自登录身份 —— 不接受请求里的 recipientId / userId 指定别人', () => {
    expect(ROUTES).toContain("const userId = c.get('userId')")
    expect(ROUTES).not.toContain('recipientId:')
    expect(SERVICE).toContain('and(eq(notifications.recipientId, userId), lt(notifications.id, cursor))')
    /** 列表 / 计数 / 标已读三条都带 `recipient_id = 当前用户` 的过滤 */
    expect(SERVICE).toContain('eq(notifications.recipientId, userId)')
    expect(SERVICE).toContain('const mine = and(eq(notifications.recipientId, userId), isNull(notifications.readAt))')
  })
})

describe('通知表与幂等去重', () => {
  it('notifications 表：三类 kind 的定位列 + read_at + created_at', () => {
    expect(SCHEMA).toContain("mysqlTable('notifications'")
    for (const col of ['recipientId', 'actorId', 'kind', 'targetKey', 'articleId', 'participationId', 'readAt', 'createdAt']) {
      expect(SCHEMA).toContain(col + ':')
    }
    expect(MIGRATION).toContain('CREATE TABLE `notifications`')
    expect(MIGRATION).toContain('`read_at` datetime(3)')
  })

  it('唯一键 (recipient_id, kind, actor_id, target_key) 是幂等去重的底', () => {
    expect(SCHEMA).toContain('notifications_dedupe_idx')
    expect(SCHEMA).toContain('.on(t.recipientId, t.kind, t.actorId, t.targetKey)')
    expect(MIGRATION).toContain(
      'CONSTRAINT `notifications_dedupe_idx` UNIQUE(`recipient_id`,`kind`,`actor_id`,`target_key`)',
    )
    expect(SERVICE).toContain('.ignore()')
    /** target_key 用空串不是 NULL —— MySQL 唯一键里 NULL 互不相等 */
    expect(SCHEMA).toContain("targetKey: varchar('target_key', { length: 64 }).notNull().default('')")
    expect(SERVICE).toContain("targetKey: ''")
  })

  it('列表倒序 + 游标 (lt id) + nextCursor；未读只算 read_at IS NULL', () => {
    expect(SERVICE).toContain('desc(notifications.id)')
    expect(SERVICE).toContain('lt(notifications.id, cursor)')
    expect(SERVICE).toContain('nextCursor:')
    expect(SERVICE).toContain('isNull(notifications.readAt)')
    expect(SERVICE).toContain('read: r.readAt !== null')
    /** 返回前多取一条来判断还有没有下一页 */
    expect(SERVICE).toContain('.limit(size + 1)')
  })

  it('标已读不改已读行的时间，且幂等', () => {
    expect(SERVICE).toContain('isNull(notifications.readAt))')
    expect(SERVICE).toContain('.set({ readAt: new Date() })')
    expect(SERVICE).toContain('inArray(notifications.id, input.ids)')
    expect(SERVICE).toContain('if (input.all)')
  })
})

describe('三类触发点', () => {
  it('点赞 → 参与记录主人；点赞行与通知同一事务、幂等；自己赞自己不通知', () => {
    expect(LIKES).toContain("import { notifyParticipationLike } from './notifications'")
    expect(LIKES).toContain('userId: participations.userId, articleId: participations.articleId')
    expect(LIKES).toContain('await notifyParticipationLike(')
    expect(LIKES).toContain('ownerId: row.userId')
    expect(LIKES).toContain('participationId,')
    expect(LIKES).toContain('db.transaction(async (tx) =>')
    expect(SERVICE).toContain('if (!input.actorId || !input.ownerId || input.actorId === input.ownerId) return')
  })

  it('关注 → 被关注者；关系行与通知同一事务；重复关注 / 取关后再关注不重复发', () => {
    expect(FOLLOWS).toContain("import { notifyFollow } from './notifications'")
    expect(FOLLOWS).toContain('await notifyFollow(followerId, followeeId, tx)')
    expect(FOLLOWS).toContain('db.transaction(async (tx) =>')
    expect(SERVICE).toContain('if (!followerId || !followeeId || followerId === followeeId) return')
    expect(SERVICE).toContain("kind: 'follow'")
    expect(SERVICE).toContain("targetKey: ''")
  })

  it('首次读完（read_count 0→1 的首次出分）→ 当时已经在关注他的每个粉丝', () => {
    expect(VIEWS).toContain("import { notifyFollowersOfRead } from './notifications'")
    expect(VIEWS).toContain('if (prev.readCount === 0) firstReads.push(articleId)')
    expect(VIEWS).toContain('if (score !== null) firstReads.push(articleId)')
    expect(VIEWS).toContain('for (const articleId of new Set(firstReads))')
    expect(VIEWS).toContain('await notifyFollowersOfRead(userId, articleId, tx)')
    /** 粉丝从关注关系表现查，不落缓存；没有粉丝就什么都不写 */
    expect(SERVICE).toContain('from(userFollows)')
    expect(SERVICE).toContain('eq(userFollows.followeeId, actorId)')
    expect(SERVICE).toContain('if (recipients.length === 0) return 0')
    /** 同一对 (粉丝, 读者, 句子) 只通知一次 */
    expect(SERVICE).toContain('kind: \'read\' as const')
    expect(SERVICE).toContain('targetKey: articleId')
  })
})
