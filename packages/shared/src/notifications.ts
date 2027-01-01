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
 * ⚠️ `actionText` 可带 `{rank}` 占位：写入时把事件发生那一刻的收件人名次
 *    （`rank_snapshot`）快照进来，列表接口按快照渲染；普通文案不受影响。
 * ⚠️ `dedupe` 决定唯一键里的 `target_key`：none → ''（按 actor 去重）；article → articleId；
 *    participation → participationId；custom → 调用方传入的业务 key（如补发能量的 requestId）。
 *    它和 `enabled` 一样只在这里配置，服务端不再按 kind 写分支。
 * ⚠️ `system: true` 的通知没有发出者（如「能量已到账」）：不要求 actorId，列表里 `actor` 为 null，
 *    端侧只显示 `actionText`，不显示头像 / 昵称 / 主页入口；落库时 actor_id 用收件人占位
 *    （唯一键里的 NULL 互不相等，不能留空）。
 */
import { AD_ENERGY_REWARD } from './constants/index'

export const NOTIFICATION_TARGET_TYPES = ['profile', 'article', 'leaderboard', 'home', 'energy'] as const
export type NotificationTargetType = (typeof NOTIFICATION_TARGET_TYPES)[number]

/** 幂等去重目标（对应 notifications.target_key） */
export type NotificationDedupe = 'none' | 'article' | 'participation' | 'custom'

export interface NotificationTypeDefinition {
  /** 稳定 kind（落库，接口的 `kind` 字段） */
  readonly kind: string
  /** 端侧主文案后缀：接在昵称后面（保留前导空格：`小A 赞了你的朗读`）；可含 `{rank}` 占位 */
  readonly actionText: string
  /** 点击去哪：`profile` = 发出者主页；`article` = 句子详情；`leaderboard` = 本句排行榜；`home` = 首页并锁定到本句 */
  readonly target: NotificationTargetType
  /** 列表是否展示关联句子的原文 */
  readonly quote: boolean
  /** 幂等去重用的 targetKey 从哪个字段来 */
  readonly dedupe: NotificationDedupe
  /** 总开关：false = 不再写新通知（历史照常显示） */
  readonly enabled: boolean
  /** 系统通知：没有发出者，列表不展示头像 / 昵称（缺省 false） */
  readonly system?: boolean
}

/**
 * ⭐ **唯一配置源**。当前各类的行为：
 *   · like   别人赞了你的参与 → 句子排行榜；展示原文；按参与记录去重
 *   · follow 别人关注了你     → 对方主页；不展示原文；按 actor 去重
 *   · read   关注的人读完新句 → 首页并锁定到该句；展示原文；按句子去重
 *   · overtake 确认成绩顶掉某名次 → 首页并锁定到该句；展示原文；按导致反超的提交去重；文案带名次快照
 *   · energy 看广告补发到账   → 能量页；系统通知（无头像 / 昵称）；按 requestId 去重
 */
export const NOTIFICATION_TYPES = [
  {
    kind: 'like',
    actionText: ' 赞了你的朗读',
    target: 'leaderboard',
    quote: true,
    dedupe: 'participation',
    enabled: true,
    system: false,
  },
  {
    kind: 'follow',
    actionText: ' 关注了你',
    target: 'profile',
    quote: false,
    dedupe: 'none',
    enabled: true,
    system: false,
  },
  {
    kind: 'read',
    actionText: ' 读了新句子',
    target: 'home',
    quote: true,
    dedupe: 'article',
    enabled: true,
    system: false,
  },
  {
    kind: 'overtake',
    actionText: ' 超越了你的朗读，你目前位列第{rank}名',
    target: 'home',
    quote: true,
    dedupe: 'custom',
    enabled: true,
    system: false,
  },
  {
    kind: 'energy',
    actionText: `能量已到账 +${AD_ENERGY_REWARD}%`,
    target: 'energy',
    quote: false,
    dedupe: 'custom',
    system: true,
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

/** 文案里可被事件快照替换的名次占位符（例如 `你目前位列第{rank}名`） */
export const NOTIFICATION_RANK_PLACEHOLDER = '{rank}'

/**
 * 按目录解析一条通知的主文案。
 * `rank` 只在目录文案含 `{rank}` 时使用；其余类型的模板原样返回。
 */
export function notificationActionTextOf(
  def: NotificationTypeDefinition,
  rank?: number | null,
): string {
  if (!def.actionText.includes(NOTIFICATION_RANK_PLACEHOLDER)) return def.actionText
  return def.actionText.replace(NOTIFICATION_RANK_PLACEHOLDER, String(rank ?? ''))
}
