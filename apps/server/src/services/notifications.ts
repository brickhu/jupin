/**
 * ⭐⭐ **站内通知**（prd §7.13，2026-12-27 定）—— 全站唯一的一张 `notifications` 表。
 *
 * 谁做了什么 → 通知谁：
 *   · `like`   别人给你**已确认的参与记录**点赞      → 参与记录的主人（`participation_likes` 的写入方调用）
 *   · `follow` 别人关注了你                          → 被关注者（`follows` 的写入方调用）
 *   · `read`   你关注的人**第一次读完**一句新句子     → 当时关注他的每一个人（`article-views` 的写入方调用）
 *
 * ⚠️ 幂等去重的底是唯一键 `(recipient_id, kind, actor_id, target_key)`：
 *    - 重复 PUT 点赞 / 重复关注（含取关后再关注）只留一条通知；
 *    - `read` 的 `targetKey = articleId`，同一个人对同一句只通知一次。
 *    - `targetKey` 用空串（不是 NULL）表示没有额外目标 —— MySQL 唯一键里 NULL 互不相等。
 * ⚠️ 自己给自己的动作不通知：自赞虽然允许，但不产生通知（关注自己本来就被禁止）。
 * ⚠️ 取消赞 / 取关**不撤回**已经发出的通知：通知是「发生过什么」的记录。
 * ⚠️ `kind = 'read'` 是「读了句子」，与通知的 `read_at`（收件人读没读这条通知）不是一回事。
 * ⚠️ 只有收件人自己能读 / 改已读状态；所有查询都带 `recipient_id = 当前用户`。
 */
import { and, count, desc, eq, inArray, isNull, lt } from 'drizzle-orm'

import { db, type Executor } from '../db'
import { articles, notifications, userFollows, users } from '../db/schema'
import type {
  NotificationActor,
  NotificationItem,
  NotificationKind,
  NotificationListResponse,
} from '@jushuo/shared'

/** 一次列表最多给多少条；游标 = 上一页最后一条的 id（倒序翻页） */
export const NOTIFICATION_PAGE_DEFAULT = 20
export const NOTIFICATION_PAGE_MAX = 50

const NOTIFICATION_KINDS: readonly NotificationKind[] = ['like', 'follow', 'read']

function isNotificationKind(v: string): v is NotificationKind {
  return (NOTIFICATION_KINDS as readonly string[]).includes(v)
}

/**
 * 点赞 → 通知参与记录的主人。幂等（唯一键去重）；自己赞自己不通知。
 * ⚠️ 调用方应把它和 `participation_likes` 的写入放在同一个事务里（传同一个 `tx`）。
 */
export async function notifyParticipationLike(
  input: { actorId: number; ownerId: number; articleId: string; participationId: string },
  tx: Executor = db,
): Promise<void> {
  if (!input.actorId || !input.ownerId || input.actorId === input.ownerId) return
  await tx
    .insert(notifications)
    .ignore()
    .values({
      recipientId: input.ownerId,
      actorId: input.actorId,
      kind: 'like',
      targetKey: input.participationId,
      articleId: input.articleId,
      participationId: input.participationId,
    })
}

/**
 * 新关注 → 通知被关注者。幂等：重复关注 / 取关后再关注都不会再发第二条。
 * ⚠️ 调用方应把它和 `user_follows` 的写入放在同一个事务里（传同一个 `tx`）。
 */
export async function notifyFollow(
  followerId: number,
  followeeId: number,
  tx: Executor = db,
): Promise<void> {
  if (!followerId || !followeeId || followerId === followeeId) return
  await tx
    .insert(notifications)
    .ignore()
    .values({
      recipientId: followeeId,
      actorId: followerId,
      kind: 'follow',
      targetKey: '',
    })
}

/**
 * 「关注的人第一次读完一句新句子」→ 给**这一刻**他的每个粉丝各写一条通知。
 *
 * ⚠️ 只在 `article_views.read_count` 从 0 变 1 的那一次调用（由 article-views 判定），
 *    不是每次出分都调 —— 否则后来新关注他的人会收到一句他很久以前读过的句子。
 * ⚠️ 批量 `insert ... ignore`：同一对 (粉丝, 读者, 句子) 只有一行；重复调用不会变多。
 * ⚠️ 自己不是自己的粉丝（关注自己已被禁止），这里仍顺手排除一次。
 */
export async function notifyFollowersOfRead(
  actorId: number,
  articleId: string,
  tx: Executor = db,
): Promise<number> {
  if (!Number.isFinite(actorId) || actorId <= 0 || !articleId) return 0
  const followers = await tx
    .select({ id: userFollows.followerId })
    .from(userFollows)
    .where(eq(userFollows.followeeId, actorId))
  const recipients = followers.map((r) => r.id).filter((id) => id !== actorId)
  if (recipients.length === 0) return 0

  /** 分批插，避免关注者很多时一条 SQL 过长（每批 200 行足够） */
  for (let i = 0; i < recipients.length; i += 200) {
    const batch = recipients.slice(i, i + 200)
    await tx
      .insert(notifications)
      .ignore()
      .values(
        batch.map((recipientId) => ({
          recipientId,
          actorId,
          kind: 'read' as const,
          targetKey: articleId,
          articleId,
        })),
      )
  }
  return recipients.length
}

/** 收件人的未读数（只数 `read_at IS NULL`） */
export async function countUnreadNotifications(userId: number, tx: Executor = db): Promise<number> {
  if (!Number.isFinite(userId) || userId <= 0) return 0
  const [row] = await tx
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.recipientId, userId), isNull(notifications.readAt)))
  return Number(row?.n ?? 0)
}

/**
 * 通知中心的第一页 / 下一页：
 *   · 倒序（最新在前），`cursor = 上一页最后一条的 id`（拿 `lt(id, cursor)`）；
 *   · 多取一条判断有没有下一页；`nextCursor = null` 表示到底了；
 *   · 同时带回未读数（页面头部与用户面板入口共用这一份权威值）。
 *
 * ⚠️ actor 用 INNER JOIN：通知的发出者总有 users 行（FK）；句子用 LEFT JOIN：
 *    句子被删 / 下架不能让通知从列表里消失（原文仍在 articles.text）。
 */
export async function listNotifications(
  userId: number,
  cursor: number | null,
  limit: number,
  tx: Executor = db,
): Promise<NotificationListResponse> {
  const size = Math.min(NOTIFICATION_PAGE_MAX, Math.max(1, Math.trunc(limit) || NOTIFICATION_PAGE_DEFAULT))
  const where =
    cursor === null || cursor === undefined || !Number.isFinite(cursor) || cursor <= 0
      ? eq(notifications.recipientId, userId)
      : and(eq(notifications.recipientId, userId), lt(notifications.id, cursor))

  const rows = await tx
    .select({
      id: notifications.id,
      kind: notifications.kind,
      actorId: users.id,
      actorNickname: users.nickname,
      actorAvatarUrl: users.avatarUrl,
      articleId: notifications.articleId,
      articleText: articles.text,
      participationId: notifications.participationId,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.actorId))
    .leftJoin(articles, eq(articles.id, notifications.articleId))
    .where(where)
    .orderBy(desc(notifications.id))
    .limit(size + 1)

  const hasMore = rows.length > size
  const visible = rows.slice(0, size)
  const items: NotificationItem[] = []
  for (const r of visible) {
    if (!isNotificationKind(r.kind)) continue
    const actor: NotificationActor = {
      id: r.actorId,
      nickname: r.actorNickname,
      avatarUrl: r.actorAvatarUrl,
    }
    items.push({
      id: r.id,
      kind: r.kind,
      actor,
      articleId: r.articleId,
      articleText: r.articleText ?? null,
      participationId: r.participationId,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    })
  }

  return {
    items,
    nextCursor: hasMore && visible.length > 0 ? visible[visible.length - 1]!.id : null,
    unreadCount: await countUnreadNotifications(userId, tx),
  }
}

/**
 * 标记通知已读：`all: true` = 全部，或 `ids: [...]` = 指定几条。
 *   · 只改**自己的**通知（recipient_id 一次都不离手）；
 *   · 只把未读的标已读（已经是已读的不改 read_at，保留第一次读的时刻）；
 *   · 幂等；返回标记之后的权威未读数。
 */
export async function markNotificationsRead(
  userId: number,
  input: { all?: boolean; ids?: number[] },
  tx: Executor = db,
): Promise<number> {
  const mine = and(eq(notifications.recipientId, userId), isNull(notifications.readAt))
  if (input.all) {
    await tx.update(notifications).set({ readAt: new Date() }).where(mine)
  } else if (input.ids && input.ids.length > 0) {
    await tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(mine, inArray(notifications.id, input.ids)))
  }
  return countUnreadNotifications(userId, tx)
}
