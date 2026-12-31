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
const CONFIRM = read('../services/confirm.ts')
const LEADERBOARD = read('../services/leaderboard.ts')
const OPENAPI_SCHEMAS = read('../openapi/schemas.ts')

/**
 * ⭐ 站内通知（prd §7.13，2026-12-27）：
 *   点赞 → 参与记录主人；新关注 → 被关注者；首次读完 → 当时的粉丝。
 *   每类通知幂等去重、排除自己、只给收件人自己看。
 *
 * ⭐ 可扩展 / 可配置（B457）：类型（文案 / 去向 / 是否带原文 / 去重 / 开关）只在 shared 的
 *   NOTIFICATION_TYPES 目录里；服务端只有统一写入口 dispatchNotification，列表按目录解析展示元数据。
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
  it('notifications 表：通用定位列 + read_at + created_at（加类型不迁表）', () => {
    expect(SCHEMA).toContain("mysqlTable('notifications'")
    for (const col of ['recipientId', 'actorId', 'kind', 'targetKey', 'articleId', 'participationId', 'rankSnapshot', 'readAt', 'createdAt']) {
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
    expect(SERVICE).toContain("def.dedupe === 'article'")
    expect(SERVICE).toContain("def.dedupe === 'participation'")
  })

  it('列表倒序 + 游标 (lt id) + nextCursor；未读只算未读且是已知类型', () => {
    expect(SERVICE).toContain('desc(notifications.id)')
    expect(SERVICE).toContain('lt(notifications.id, cursor)')
    expect(SERVICE).toContain('nextCursor:')
    expect(SERVICE).toContain('isNull(notifications.readAt)')
    expect(SERVICE).toContain('inArray(notifications.kind, NOTIFICATION_KINDS)')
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

describe('统一写入口 dispatchNotification（可扩展的核心）', () => {
  it('只有一个写通知入口：不再有 notifyParticipateLike / notifyFollow / notifyFollowersOfRead 这类专属 helper', () => {
    expect(SERVICE).toContain('export async function dispatchNotification(')
    expect(SERVICE).not.toContain('notifyParticipationLike')
    expect(SERVICE).not.toContain('notifyFollow')
    expect(SERVICE).not.toContain('notifyFollowersOfRead')
  })

  it('类型配置从 shared 目录查：未知 / 关停不写；按目录的 dedupe 生成 targetKey', () => {
    expect(SERVICE).toContain("from '@jushuo/shared'")
    expect(SERVICE).toContain('NOTIFICATION_KINDS')
    expect(SERVICE).toContain('notificationTypeOf(input.kind)')
    expect(SERVICE).toContain('if (!def || !def.enabled) return 0')
    expect(SERVICE).toContain('const targetKey =')
    expect(SERVICE).toContain("def.dedupe === 'article'")
    expect(SERVICE).toContain("def.dedupe === 'participation'")
  })

  it('统一过滤自己与无效收件人，并批量幂等写', () => {
    expect(SERVICE).toContain('id > 0 && (system || id !== input.actorId)')
    expect(SERVICE).toContain('new Set(')
    expect(SERVICE).toContain('for (let i = 0; i < rows.length; i += NOTIFY_BATCH)')
    expect(SERVICE).toContain('.insert(notifications).ignore().values(rows.slice(i, i + NOTIFY_BATCH))')
  })

  it('目录要求的上下文字段缺失时直接抛错（接线错误不静默丢通知）', () => {
    expect(SERVICE).toContain("const needsArticle = def.dedupe === 'article' || targetNeedsArticle(def.target)")
    expect(SERVICE).toContain("target === 'article' || target === 'leaderboard' || target === 'home'")
    expect(SERVICE).toContain('throw new Error(`通知 ${def.kind} 缺 articleId')
    expect(SERVICE).toContain('throw new Error(`通知 ${def.kind} 缺 participationId')
    expect(SERVICE).toContain('throw new Error(`通知 ${def.kind} 缺 targetKey（dedupe=custom）')
  })

  it('列表的文案 / 去向 / 原文完全按目录解析，不按 kind 分支', () => {
    expect(SERVICE).toContain('const def = notificationTypeOf(r.kind)')
    expect(SERVICE).toContain('actionText: notificationActionTextOf(def, r.rankSnapshot),')
    expect(SERVICE).toContain('type: def.target,')
    expect(SERVICE).toContain('articleText: def.quote ? (r.articleText ?? null) : null,')
    expect(SERVICE).not.toContain("' 赞了你的朗读'")
    expect(SERVICE).not.toContain("' 关注了你'")
    expect(SERVICE).not.toContain("' 读了新句子'")
  })
})

describe('接口契约跟随目录', () => {
  it('OpenAPI 的 kind 枚举从 guard 目录生成，并自带 actionText + link', () => {
    expect(OPENAPI_SCHEMAS).toContain('NOTIFICATION_KINDS')
    expect(OPENAPI_SCHEMAS).toContain('NOTIFICATION_TARGET_TYPES')
    expect(OPENAPI_SCHEMAS).toContain('kind: z.enum(NOTIFICATION_KINDS)')
    expect(OPENAPI_SCHEMAS).toContain('NotificationLinkSchema')
    expect(OPENAPI_SCHEMAS).toContain('actionText: z.string()')
    expect(OPENAPI_SCHEMAS).toContain('link: NotificationLinkSchema')
    /** 不再在 schema 里手写三种 kind 的字面量枚举 */
    expect(OPENAPI_SCHEMAS).not.toContain("z.enum(['like', 'follow', 'read'])")
  })
})

describe('触发点（只传受众和上下文，不再各自拼文案 / 去重）', () => {
  it('点赞 → 参与记录主人；点赞行与通知同一事务', () => {
    expect(LIKES).toContain("import { dispatchNotification } from './notifications'")
    expect(LIKES).toContain('userId: participations.userId, articleId: participations.articleId')
    expect(LIKES).toContain('await dispatchNotification({')
    expect(LIKES).toContain("kind: 'like',")
    expect(LIKES).toContain('recipientIds: [row.userId],')
    expect(LIKES).toContain('articleId: row.articleId,')
    expect(LIKES).toContain('participationId,')
    expect(LIKES).toContain('db.transaction(async (tx) =>')
  })

  it('关注 → 被关注者；关系行与通知同一事务', () => {
    expect(FOLLOWS).toContain("import { dispatchNotification } from './notifications'")
    expect(FOLLOWS).toContain('await dispatchNotification({')
    expect(FOLLOWS).toContain("kind: 'follow',")
    expect(FOLLOWS).toContain('recipientIds: [followeeId],')
    expect(FOLLOWS).toContain('db.transaction(async (tx) =>')
  })

  it('首次读完（read_count 0→1 的首次出分）→ 当时已经在关注他的每个粉丝', () => {
    expect(VIEWS).toContain("import { dispatchNotification, followerIdsOf } from './notifications'")
    expect(VIEWS).toContain('if (prev.readCount === 0) firstReads.add(articleId)')
    expect(VIEWS).toContain('if (score !== null) firstReads.add(articleId)')
    expect(VIEWS).toContain('for (const articleId of firstReads)')
    expect(VIEWS).toContain('const followerIds = await followerIdsOf(userId, tx)')
    expect(VIEWS).toContain("kind: 'read',")
    expect(VIEWS).toContain('recipientIds: followerIds,')
    expect(VIEWS).toContain('articleId,')
    /** 粉丝从关注关系表现查，不落缓存 */
    expect(SERVICE).toContain('from(userFollows)')
    expect(SERVICE).toContain('eq(userFollows.followeeId, userId)')
  })

  it('反超通知：确认让本人名次变好时，取新名次后一位（被顶掉者）发 overtake', () => {
    expect(CONFIRM).toContain("import { dispatchNotification } from './notifications'")
    expect(CONFIRM).toContain("from './leaderboard'")
    expect(CONFIRM).toContain('getParticipationAtRank')
    /** 名次快照：确认前后各取一次，新名次比旧名次好才算反超（首次上榜按 0 处理） */
    expect(CONFIRM).toContain('const rankBefore = await getRank(row.articleId, userId, tx)')
    expect(CONFIRM).toContain('const rankAfter = await getRank(row.articleId, userId, tx)')
    expect(CONFIRM).toContain(
      'const improved = rankAfter.rank > 0 && (rankBefore.rank === 0 || rankAfter.rank < rankBefore.rank)',
    )
    /** 只通知新名次 +1 的那一位，不群发所有被越过的人 */
    expect(CONFIRM).toContain('getParticipationAtRank(row.articleId, rankAfter.rank + 1, tx)')
    expect(CONFIRM).toContain("kind: 'overtake'")
    expect(CONFIRM).toContain('recipientIds: [overtaken.userId]')
    expect(CONFIRM).toContain('targetKey: submissionId')
    expect(CONFIRM).toContain('rank: rankAfter.rank + 1')
    expect(CONFIRM).toContain('tx,')
    /** 名次读取与榜单排序同一三键全序 */
    expect(LEADERBOARD).toContain('export async function getParticipationAtRank(')
    expect(LEADERBOARD).toContain('desc(participations.bestScore)')
    expect(LEADERBOARD).toContain('asc(participations.reachedAt)')
    expect(LEADERBOARD).toContain('asc(participations.userId)')
    expect(LEADERBOARD).toContain('.offset(rank - 1)')
  })
})
