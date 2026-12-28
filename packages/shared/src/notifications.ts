/**
 * ⭐ **站内通知类型目录**（prd §7.13）—— 通知类型只有这一张配置表。
 *
 * 加一种通知：
 *   ① 在下面的 `NOTIFICATION_TYPES` 加一条（kind / 文案 / 点击去向 / 是否带原文 / 去重目标 / 总开关）；
 *   ② 在事件发生处调一次 `dispatchNotification({ kind, actorId, recipientIds, ... })`
 *      （服务端 services/notifications.ts）。
 *   不需要改列表 / 未读数 / 已读接口；列表响应会自动带上这里解析出的 `actionText` 与 `link`，
 *   端侧也只认通用 `link.type`。只有「全新的点击目标类型」才需要改端侧路由映射。
 *
 * ⚠️ `kind` 是落库的稳定 key —— 已有类型不要改名；要停用就把 `enabled` 置 false
 *    （只是不再写新通知，已经写下的历史仍照常展示）。
 * ⚠️ `target` 是端侧认识的目标**类型**，`profile` 永远指通知的 actor；`article` / `leaderboard`
 *    由关联的 articleId 定位。`quote` 决定列表是否下发 `articleText`（不改变落库的 articleId）。
 * ⚠️ `dedupe` 决定唯一键里的 `target_key`：none → ''（按 actor 去重）；article → articleId；
 *    participation → participationId。它和 `enabled` 一样只在这里配置，服务端不再按 kind 写分支。
 */
export const NOTIFICATION_TARGET_TYPES = ['profile', 'article', 'leaderboard', 'home'] as const
export type NotificationTargetType = (typeof NOTIFICATION_TARGET_TYPES)[number]

/** 幂等去重目标（对应 notifications.target_key） */
export type NotificationDedupe = 'none' | 'article' | 'participation'

export interface NotificationTypeDefinition {
  /** 稳定 kind（落库，接口的 `kind` 字段） */
  readonly kind: string
  /** 端侧主文案后缀：接在昵称后面（保留前导空格：`小A 赞了你的朗读`） */
  readonly actionText: string
  /** 点击去哪：`profile` = 发出者主页；`article` = 句子详情；`leaderboard` = 本句排行榜；`home` = 首页并锁定到本句 */
  readonly target: NotificationTargetType
  /** 列表是否展示关联句子的原文 */
  readonly quote: boolean
  /** 幂等去重用的 targetKey 从哪个字段来 */
  readonly dedupe: NotificationDedupe
  /** 总开关：false = 不再写新通知（历史照常显示） */
  readonly enabled: boolean
}

/**
 * ⭐ **唯一配置源**。当前三类的行为：
 *   · like   别人赞了你的参与 → 句子排行榜；展示原文；按参与记录去重
 *   · follow 别人关注了你     → 对方主页；不展示原文；按 actor 去重
 *   · read   关注的人读完新句 → 首页并锁定到该句；展示原文；按句子去重
 */
export const NOTIFICATION_TYPES = [
  {
    kind: 'like',
    actionText: ' 赞了你的朗读',
    target: 'leaderboard',
    quote: true,
    dedupe: 'participation',
    enabled: true,
  },
  {
    kind: 'follow',
    actionText: ' 关注了你',
    target: 'profile',
    quote: false,
    dedupe: 'none',
    enabled: true,
  },
  {
    kind: 'read',
    actionText: ' 读了新句子',
    target: 'home',
    quote: true,
    dedupe: 'article',
    enabled: true,
  },
] as const satisfies readonly NotificationTypeDefinition[]

/** 目录里定义的通知类型（以后新增自动进入联合类型） */
export type NotificationKind = (typeof NOTIFICATION_TYPES)[number]['kind']

/** 具体某一条目录项（kind 是字面量联合） */
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

/** 给 OpenAPI 的 kind 枚举用：由目录推导，不在别处手写 kind 列表 */
export const NOTIFICATION_KINDS = NOTIFICATION_TYPES.map((t) => t.kind) as [
  NotificationKind,
  ...NotificationKind[],
]

const BY_KIND: ReadonlyMap<string, NotificationType> = new Map(
  NOTIFICATION_TYPES.map((t) => [t.kind as NotificationKind, t]),
)

/** 按 kind 取配置；不认识的 kind（旧数据 / 拼错）返回 undefined */
export function notificationTypeOf(kind: string): NotificationType | undefined {
  return BY_KIND.get(kind)
}
