/**
 * ⭐⭐ **站内通知**（prd §7.13）—— 全站只有一张 `notifications` 表 + 一个写入口。
 *
 * 通知类型不写死在这份文件里：文案 / 点击去向 / 是否带原文 / 去重目标 / 总开关都在
 * `@jushuo/shared` 的 `NOTIFICATION_TYPES` 目录（见 packages/shared/src/notifications.ts）。
 * 这里只做三件事：
 *   · `dispatchNotification(input)` —— **唯一写入口**：查目录 → 过滤收件人 → 算 targetKey → 批量 insert ignore；
 *   · `listNotifications` / `countUnreadNotifications` / `markNotificationsRead` —— 读 / 未读数 / 标已读；
 *   · `followerIdsOf` —— 给「关注的人读完新句子」取当时的粉丝（业务读取，不是通用规则）。
 *
 * ⚠️ 新增一类通知 = 目录加一条 + 事件源调一次 `dispatchNotification`（prd §7.13「扩展与配置」）。
 *    不按 kind 写分支；未知类型（目录里没有）不写也不展示，`enabled: false` 只停新写入、历史照常显示。
 * ⚠️ 幂等去重的底是唯一键 `(recipient_id, kind, actor_id, target_key)`：
 *    `targetKey` 由目录的 `dedupe` 决定（none='' / article=articleId / participation=participationId）；
 *    重复点赞 / 重复关注（含取关后再关注）/ 同一句首次读完都只会有一行。
 *    `targetKey` 用空串不是 NULL —— MySQL 唯一键里 NULL 互不相等。
 * ⚠️ 自己给自己的动作不通知：`dispatchNotification` 统一剔除 actor 自己（自赞允许但不通知）。
 * ⚠️ 系统通知（目录 `system: true`，如能量补发到账）没有发出者：不要求 actorId，不过滤自己；
 *    落库用收件人自己占位（唯一键要非 NULL），列表返回 `actor: null` / `system: true`。
 * ⚠️ 取消赞 / 取关**不撤回**已经发出的通知：通知是「发生过什么」的记录。
 * ⚠️ `kind = 'read'` 是「读了句子」，与通知的 `read_at`（收件人读没读这条通知）不是一回事。
 * ⚠️ 只有收件人自己能读 / 改已读状态；所有查询都带 `recipient_id = 当前用户`。
 */
import { and, count, desc, eq, inArray, isNull, lt } from 'drizzle-orm'

import {
  NOTIFICATION_KINDS,
  NOTIFICATION_RANK_PLACEHOLDER,
  notificationActionTextOf,
  notificationTypeOf,
  type NotificationItem,
  type NotificationKind,
  type NotificationListResponse,
  type NotificationTargetType,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles, notifications, userFollows, users } from '../db/schema'

/** 一次列表最多给多少条；游标 = 上一页最后一条的 id（倒序翻页） */
export const NOTIFICATION_PAGE_DEFAULT = 20
export const NOTIFICATION_PAGE_MAX = 50

/** 批量插的行数上限（关注者很多时避免一条 SQL 过长） */
const NOTIFY_BATCH = 200

export interface DispatchNotificationInput {
  /** 类型 key；必须是 shared 目录里存在的 kind（运行时再查一次，未知不写） */
  kind: NotificationKind
  /** 做出动作的人；系统通知（目录 system=true）不需要 */
  actorId?: number
  /** 收件人；会自动去重、过滤无效 id 与 actor 自己 */
  recipientIds: Iterable<number>
  /** 关联句子：target 为 article / leaderboard 或 dedupe=article 时必填 */
  articleId?: string | null
  /** 参与记录：dedupe=participation 时必填（如「被赞」） */
  participationId?: string | null
  /** dedupe=custom 时必填：调用方给的业务去重 key（如能量补发的 requestId） */
  targetKey?: string | null
  /** 目录 actionText 含 `{rank}` 时必填：事件发生那一刻**收件人**的名次快照 */
  rank?: number | null
  /** 和业务写入放同一个事务时传入（默认用 db） */
  tx?: Executor
}

function cleanId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  return s || null
}

/** 这些点击去向需要 articleId 才能定位（profile / energy 不需要） */
function targetNeedsArticle(target: NotificationTargetType): boolean {
  return target === 'article' || target === 'leaderboard' || target === 'home'
}

/**
 * ⭐ **全站唯一写通知的入口**（prd §7.13）—— 加新类型不用改这里。
 *
 * 步骤：查目录（未知 / 关停 → 0）→ 过滤 actor 自己与无效收件人（系统通知不过滤自己）
 * → 校验目录要求的上下文字段 → 按 `dedupe` 算 `targetKey` → 分批 `insert ... ignore`（唯一键去重）。
 *
 * @returns 尝试写入的收件人数（去重后；实际新插入数可能更少 —— 重复动作被唯一键忽略）
 * @throws 目录要求了 articleId / participationId 但调用方没给：这是接线错误，直接暴露
 *         （例如新增一种 dedupe=participation 的类型却忘了传 participationId）
 */
export async function dispatchNotification(input: DispatchNotificationInput): Promise<number> {
  const tx = input.tx ?? db
  const def = notificationTypeOf(input.kind)
  if (!def || !def.enabled) return 0
  const system = def.system === true
  if (!system && (!Number.isFinite(input.actorId) || (input.actorId ?? 0) <= 0)) return 0

  const recipients = Array.from(
    new Set(
      Array.from(input.recipientIds ?? []).filter(
        (id) => Number.isFinite(id) && id > 0 && (system || id !== input.actorId),
      ),
    ),
  )
  if (recipients.length === 0) return 0

  const articleId = cleanId(input.articleId)
  const participationId = cleanId(input.participationId)
  const customKey = cleanId(input.targetKey)
  const needsArticle = def.dedupe === 'article' || targetNeedsArticle(def.target)
  if (needsArticle && !articleId) {
    throw new Error(`通知 ${def.kind} 缺 articleId（target=${def.target}, dedupe=${def.dedupe}）`)
  }
  if (def.dedupe === 'participation' && !participationId) {
    throw new Error(`通知 ${def.kind} 缺 participationId（dedupe=participation）`)
  }
  if (def.dedupe === 'custom' && !customKey) {
    throw new Error(`通知 ${def.kind} 缺 targetKey（dedupe=custom）`)
  }
  const needsRank = def.actionText.includes(NOTIFICATION_RANK_PLACEHOLDER)
  if (needsRank && (!Number.isInteger(input.rank) || (input.rank ?? 0) <= 0)) {
    throw new Error(`通知 ${def.kind} 缺 rank（actionText 含 ${NOTIFICATION_RANK_PLACEHOLDER}）`)
  }

  const targetKey =
    def.dedupe === 'article'
      ? articleId!
      : def.dedupe === 'participation'
        ? participationId!
        : def.dedupe === 'custom'
          ? customKey!
          : ''

  const rows = recipients.map((recipientId) => ({
    recipientId,
    /**
     * ⚠️ 系统通知没有发出者：actor_id 列非空且要参与唯一键去重，
     *    用收件人自己占位；列表按目录的 system 标记把 actor 置 null，不展示头像 / 昵称。
     */
    actorId: system ? recipientId : input.actorId!,
    kind: def.kind,
    targetKey,
    articleId,
    participationId,
    rankSnapshot: needsRank ? input.rank! : null,
  }))
  for (let i = 0; i < rows.length; i += NOTIFY_BATCH) {
    await tx.insert(notifications).ignore().values(rows.slice(i, i + NOTIFY_BATCH))
  }
  return rows.length
}

/**
 * 「关注的人读完新句子」的受众：**这一刻**关注该读者的每个人。
 * 这只是业务读取（不写），是不是发、发给谁、怎么去重由 dispatchNotification + 目录决定。
 */
export async function followerIdsOf(userId: number, tx: Executor = db): Promise<number[]> {
  if (!Number.isFinite(userId) || userId <= 0) return []
  const rows = await tx
    .select({ id: userFollows.followerId })
    .from(userFollows)
    .where(eq(userFollows.followeeId, userId))
  return rows.map((r) => r.id).filter((id) => id !== userId)
}

/** 收件人的未读数（只数未读、且是目录里认识的类型） */
export async function countUnreadNotifications(userId: number, tx: Executor = db): Promise<number> {
  const counts = await countUnreadNotificationsOf([userId], tx)
  return counts.get(userId) ?? 0
}

/**
 * ⭐ 批量取多个收件人的未读数（打卡提醒这类一次发多人的场景用，避免逐人查库）。
 * 只数未读、且是目录里认识的类型；没有未读的 id 也会在 Map 里给出 0。
 */
export async function countUnreadNotificationsOf(
  userIds: Iterable<number>,
  tx: Executor = db,
): Promise<Map<number, number>> {
  const ids = Array.from(new Set(userIds)).filter((id) => Number.isFinite(id) && id > 0)
  const out = new Map<number, number>()
  if (ids.length === 0) return out
  const rows = await tx
    .select({ userId: notifications.recipientId, n: count() })
    .from(notifications)
    .where(
      and(
        inArray(notifications.recipientId, ids),
        isNull(notifications.readAt),
        inArray(notifications.kind, NOTIFICATION_KINDS),
      ),
    )
    .groupBy(notifications.recipientId)
  for (const r of rows) out.set(Number(r.userId), Number(r.n))
  for (const id of ids) if (!out.has(id)) out.set(id, 0)
  return out
}

/**
 * 通知中心的第一页 / 下一页：
 *   · 倒序（最新在前），`cursor = 上一页最后一条的 id`（拿 `lt(id, cursor)`）；
 *   · 只取目录里认识的类型（未知 kind 的旧行不展示，也不计入未读）；
 *   · 多取一条判断有没有下一页；`nextCursor = null` 表示到底了；
 *   · 同时带回未读数（页面头部与用户面板入口共用这一份权威值）。
 *
 * ⚠️ 列表的展示元数据全部按**目录**解析：
 *    `actionText` = 目录的文案（`{rank}` 用该行名次快照填充）；`link` = 目录的 target；
 *    `articleText` 只有 quote=true 才下发。
 *    端侧不按 kind 写文案 / 跳转 ⇒ 以后加类型不用改列表接口或端侧视图。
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
  const audience =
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
      rankSnapshot: notifications.rankSnapshot,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.actorId))
    .leftJoin(articles, eq(articles.id, notifications.articleId))
    .where(and(inArray(notifications.kind, NOTIFICATION_KINDS), audience))
    .orderBy(desc(notifications.id))
    .limit(size + 1)

  const hasMore = rows.length > size
  const visible = rows.slice(0, size)
  const items: NotificationItem[] = []
  for (const r of visible) {
    const def = notificationTypeOf(r.kind)
    if (!def) continue
    const system = def.system === true
    items.push({
      id: r.id,
      kind: def.kind,
      actionText: notificationActionTextOf(def, r.rankSnapshot),
      link: {
        type: def.target,
        articleId: def.target === 'profile' ? null : (r.articleId ?? null),
      },
      system,
      actor: system
        ? null
        : {
            id: r.actorId,
            nickname: r.actorNickname,
            avatarUrl: r.actorAvatarUrl,
          },
      articleId: r.articleId,
      /** quote=false 的类型不下发原文（落库的 articleId 仍在，供点击定位） */
      articleText: def.quote ? (r.articleText ?? null) : null,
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
