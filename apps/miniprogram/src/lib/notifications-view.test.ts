import type { NotificationItem } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import { notificationRowOf } from './notifications-view'

const itemOf = (over: Partial<NotificationItem> = {}): NotificationItem => ({
  id: 11,
  kind: 'like',
  actor: { id: 7, nickname: '小A', avatarUrl: 'cloud://avatar.png' },
  articleId: 'abc123',
  articleText: 'The world is like a mirror.',
  participationId: 'p1',
  createdAt: new Date().toISOString(),
  read: false,
  ...over,
})

/** 通知列表的纯视图映射（prd §7.13）：三种 kind 的文案 / 引用 / 去向各只有一处 */
describe('通知行视图', () => {
  it('被赞：文案 + 句子原文 → 本句排行榜', () => {
    const row = notificationRowOf(itemOf({ kind: 'like' }))
    expect(row.actorName).toBe('小A')
    expect(row.actionText).toBe(' 赞了你的朗读')
    expect(row.quoteText).toBe('The world is like a mirror.')
    expect(row.url).toBe('/pages/leaderboard/leaderboard?articleId=abc123')
    expect(row.read).toBe(false)
    /** 头像换址靠这两个字段（attachAvatarSrc 的入参口径） */
    expect(row.userId).toBe(7)
    expect(row.actorId).toBe(7)
    expect(row.avatarUrl).toBe('cloud://avatar.png')
  })

  it('新关注：没有句子原文 → 对方主页', () => {
    const row = notificationRowOf(
      itemOf({ kind: 'follow', articleId: null, articleText: null, participationId: null }),
    )
    expect(row.actionText).toBe(' 关注了你')
    expect(row.quoteText).toBe('')
    expect(row.url).toBe('/pages/profile/profile?u=7')
  })

  it('关注的人读了新句子：文案 + 原文 → 本句句子详情', () => {
    const row = notificationRowOf(itemOf({ kind: 'read', participationId: null }))
    expect(row.actionText).toBe(' 读了新句子')
    expect(row.quoteText).toBe('The world is like a mirror.')
    expect(row.url).toBe('/pages/sentence/index?articleId=abc123')
  })

  it('昵称空 / 脏句子 id 有兜底：不空白、不产生坏地址', () => {
    const noName = notificationRowOf(itemOf({ actor: { id: 9, nickname: '  ', avatarUrl: null } }))
    expect(noName.actorName).toBe('句拼用户')
    expect(noName.avatarSrc).toBe('')
    expect(noName.avatarUrl).toBeNull()

    const noArticle = notificationRowOf(itemOf({ kind: 'read', articleId: null, articleText: null }))
    expect(noArticle.url).toBe('/pages/profile/profile?u=7')
    expect(noArticle.quoteText).toBe('')

    const alreadyRead = notificationRowOf(itemOf({ read: true }))
    expect(alreadyRead.read).toBe(true)
  })
})
