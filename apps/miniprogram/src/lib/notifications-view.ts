import type { NotificationItem, NotificationKind } from '@jushuo/shared'

import { ROUTES } from './route'
import { relTimeText } from './time-text'

/**
 * ⭐ **通知中心列表的纯视图映射**（prd §7.13）—— 不取数、不调 wx API，可以直接单测。
 *
 * 三种 kind 的文案与点击去向只有这里一处：
 *   · like   —— `{昵称} 赞了你的朗读` + 句子原文 → 本句排行榜
 *   · follow —— `{昵称} 关注了你`（没有句子）   → 对方主页
 *   · read   —— `{昵称} 读了新句子` + 句子原文 → 本句句子详情
 *
 * ⚠️ `avatarUrl` / `userId` 留在行上，是为了让页面接着走 `attachAvatarSrc`
 *    （云 fileID 换址；没头像用 userId 生成 hash-avatar —— 与全站头像同一条规则）。
 * ⚠️ 昵称缺失时用「句拼用户」兜底；不要空白一块。
 */
export interface NotificationRowView {
  id: number
  kind: NotificationKind
  /** 通知发出者（点击 follow 去他的主页用） */
  actorId: number
  /** 与 `avatarUrl` 一起喂给 attachAvatarSrc：它的字段名是 userId */
  userId: number
  actorName: string
  avatarUrl: string | null
  /** 换址后的可显示头像（页面 attachAvatarSrc 填） */
  avatarSrc: string
  /** 行内主文案：昵称（加粗） + 动作（不加粗） */
  actionText: string
  /** 关联句子的原文（follow 没有；like / read 有） */
  quoteText: string
  timeText: string
  read: boolean
  /** 点这一行去哪（已编码好的站内地址） */
  url: string
}

const ACTION_TEXT: Record<NotificationKind, string> = {
  like: ' 赞了你的朗读',
  follow: ' 关注了你',
  read: ' 读了新句子',
}

function destinationOf(item: NotificationItem): string {
  if (item.kind === 'follow') {
    return ROUTES.profileHome.url + '?u=' + encodeURIComponent(String(item.actor.id))
  }
  const articleId = item.articleId ?? ''
  if (articleId) {
    if (item.kind === 'read') {
      return ROUTES.sentence.url + '?articleId=' + encodeURIComponent(articleId)
    }
    return ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId)
  }
  /** 缺句子 id 的脏数据不该点出坏地址：退回发出者主页 */
  return ROUTES.profileHome.url + '?u=' + encodeURIComponent(String(item.actor.id))
}

export function notificationRowOf(item: NotificationItem): NotificationRowView {
  const actorName = (item.actor.nickname ?? '').trim() || '句拼用户'
  return {
    id: item.id,
    kind: item.kind,
    actorId: item.actor.id,
    userId: item.actor.id,
    actorName,
    avatarUrl: item.actor.avatarUrl,
    avatarSrc: '',
    actionText: ACTION_TEXT[item.kind] ?? '',
    quoteText: item.kind === 'follow' ? '' : String(item.articleText ?? '').trim(),
    timeText: relTimeText(item.createdAt),
    read: item.read,
    url: destinationOf(item),
  }
}
