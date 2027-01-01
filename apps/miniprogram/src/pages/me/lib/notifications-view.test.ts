import type { NotificationItem } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import { notificationRowOf } from './notifications-view'

const itemOf = (over: Partial<NotificationItem> = {}): NotificationItem => ({
  id: 11,
  kind: 'like',
  actionText: ' 赞了你的朗读',
  link: { type: 'leaderboard', articleId: 'abc123' },
  system: false,
  actor: { id: 7, nickname: '小A', avatarUrl: 'cloud://avatar.png' },
  articleId: 'abc123',
  articleText: 'The world is like a mirror.',
  participationId: 'p1',
  createdAt: new Date().toISOString(),
  read: false,
  ...over,
})

/**
 * 通知列表的纯视图映射（prd §7.13）：
 * 文案 / 去向由服务端按通知目录解析好，端侧只认通用字段，不按 kind 写分支。
 */
describe('通知行视图', () => {
  it('被赞：用服务端给的文案 + 句子原文 → 本句排行榜', () => {
    const row = notificationRowOf(itemOf())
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
      itemOf({
        kind: 'follow',
        actionText: ' 关注了你',
        link: { type: 'profile', articleId: null },
        articleId: null,
        articleText: null,
        participationId: null,
      }),
    )
    expect(row.actionText).toBe(' 关注了你')
    expect(row.quoteText).toBe('')
    expect(row.url).toBe('/pages/profile/profile?u=7')
  })

  it('关注的人读了新句子：文案 + 原文 → 首页并锁定到本句', () => {
    const row = notificationRowOf(
      itemOf({
        kind: 'read',
        actionText: ' 读了新句子',
        link: { type: 'home', articleId: 'abc123' },
        participationId: null,
      }),
    )
    expect(row.actionText).toBe(' 读了新句子')
    expect(row.quoteText).toBe('The world is like a mirror.')
    expect(row.url).toBe('/pages/index/index?articleId=abc123')
    expect(row.homeArticleId).toBe('abc123')
  })

  it('被反超：服务端已填好名次文案 + 原文 → 回首页锁定该句', () => {
    const row = notificationRowOf(
      itemOf({
        kind: 'overtake',
        actionText: ' 超越了你的朗读，你目前位列第3名',
        link: { type: 'home', articleId: 'abc123' },
        participationId: null,
      }),
    )
    expect(row.actorName).toBe('小A')
    expect(row.actionText).toBe(' 超越了你的朗读，你目前位列第3名')
    expect(row.quoteText).toBe('The world is like a mirror.')
    expect(row.url).toBe('/pages/index/index?articleId=abc123')
    expect(row.homeArticleId).toBe('abc123')
    expect(row.read).toBe(false)
  })

  it('⭐ 不按 kind 硬编码：换文案 / 换 link 类型后行视图跟着服务端元数据走', () => {
    /** 用现有 kind 验证视图不读 ACTION_TEXT；新增类型（用既有 target）无需改这里 */
    const custom = notificationRowOf(
      itemOf({
        kind: 'like',
        actionText: ' 回复了你的朗读',
        link: { type: 'article', articleId: 'new-article' },
        articleId: 'new-article',
      }),
    )
    expect(custom.actionText).toBe(' 回复了你的朗读')
    expect(custom.url).toBe('/pages/sentence/index?articleId=new-article')
    expect(custom.homeArticleId).toBe('')

    /** quote=false 时服务端不下发 articleText，端侧不显示原文 */
    const plain = notificationRowOf(itemOf({ articleText: null }))
    expect(plain.quoteText).toBe('')
  })

  it('昵称空 / 脏句子 id 有兜底：不空白、不产生坏地址', () => {
    const noName = notificationRowOf(itemOf({ actor: { id: 9, nickname: '  ', avatarUrl: null } }))
    expect(noName.actorName).toBe('句拼用户')
    expect(noName.avatarSrc).toBe('')
    expect(noName.avatarUrl).toBeNull()

    const noArticle = notificationRowOf(
      itemOf({
        kind: 'read',
        link: { type: 'home', articleId: null },
        articleId: null,
        articleText: null,
      }),
    )
    expect(noArticle.url).toBe('/pages/profile/profile?u=7')
    expect(noArticle.homeArticleId).toBe('')
    expect(noArticle.quoteText).toBe('')

    const alreadyRead = notificationRowOf(itemOf({ read: true }))
    expect(alreadyRead.read).toBe(true)
  })

  it('系统通知（能量补发到账）：无 actor 不显示头像 / 昵称，点击去能量页', () => {
    const row = notificationRowOf(
      itemOf({
        kind: 'energy',
        actionText: '能量已到账 +20%',
        link: { type: 'energy', articleId: null },
        system: true,
        actor: null,
        articleId: null,
        articleText: null,
        participationId: null,
      }),
    )
    expect(row.showAvatar).toBe(false)
    expect(row.actorName).toBe('')
    expect(row.actionText).toBe('能量已到账 +20%')
    expect(row.url).toBe('/pages/me/energy/energy')
  })
})
