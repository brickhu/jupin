import type { NotificationItem, NotificationKind } from '@jushuo/shared'

import { ROUTES } from '../../../lib/route'
import { relTimeText } from '../../../lib/time-text'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ **通知中心列表的纯视图映射**（prd §7.13）—— 不取数、不调 wx API，可以直接单测。
 *
 * **不按 kind 写文案 / 跳转**：主文案来自服务端按通知目录解析好的 `item.actionText`，
 * 点击去向只认通用 `item.link.type`（profile / article / leaderboard / home）。
 * ⇒ 新增一种通知（用既有目标类型）不用改端侧视图；这里只负责把通用元数据拼成模板字段。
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
  /** 非空 = 这一行要回首页并锁定到该句（走 backToHome，不压一层新首页） */
  homeArticleId: string
}

function destinationOf(item: NotificationItem): { url: string; homeArticleId: string } {
  const articleId = item.link.articleId ?? item.articleId ?? ''
  if (articleId) {
    const encoded = encodeURIComponent(articleId)
    if (item.link.type === 'article') {
      return { url: ROUTES.sentence.url + '?articleId=' + encoded, homeArticleId: '' }
    }
    if (item.link.type === 'leaderboard') {
      return { url: ROUTES.leaderboard.url + '?articleId=' + encoded, homeArticleId: '' }
    }
    if (item.link.type === 'home') {
      return {
        url: ROUTES.home.url + '?articleId=' + encoded,
        homeArticleId: articleId,
      }
    }
  }
  /** profile，或缺句子 id 的脏 article 链接：都落到发出者主页，不点出坏地址 */
  return {
    url: ROUTES.profileHome.url + '?u=' + encodeURIComponent(String(item.actor.id)),
    homeArticleId: '',
  }
}

export function notificationRowOf(item: NotificationItem): NotificationRowView {
  const actorName = (item.actor.nickname ?? '').trim() || COPY.messages.common.appUser
  const destination = destinationOf(item)
  return {
    id: item.id,
    kind: item.kind,
    actorId: item.actor.id,
    userId: item.actor.id,
    actorName,
    avatarUrl: item.actor.avatarUrl,
    avatarSrc: '',
    actionText: item.actionText,
    /** 是否带原文由服务端按目录的 quote 决定；端侧有就显示 */
    quoteText: String(item.articleText ?? '').trim(),
    timeText: relTimeText(item.createdAt),
    read: item.read,
    url: destination.url,
    homeArticleId: destination.homeArticleId,
  }
}
