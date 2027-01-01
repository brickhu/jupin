import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { COPY } from '../../copy/zh-CN'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const PAGE = read('./index.ts')
const PAGE_WXML = read('./index.wxml')
const PLAYER = read('../../components/player/player.ts')
const PLAYER_WXML = read('../../components/player/player.wxml')

/**
 * ⭐ 首页浏览态底部的未读通知入口（用户 2026-12-28 定）：
 *   替换原「滑动切句，点词听发音，长按看释义」提示；note 图标 + 「N 条未读」。
 *   0 条 = 灰色小字；有未读 = 强调色 + 闪烁；点它进通知中心。
 */
describe('首页未读通知入口', () => {
  it('player 的「N 条未读」替换旧操作提示：note 图标 + 数字文案', () => {
    expect(PLAYER_WXML).not.toContain('滑动切句，点词听发音，长按看释义')
    expect(PLAYER_WXML).toContain('name="local:alert"')
    expect(PLAYER_WXML).toContain('{{unreadCount}} {{copy.unreadSuffix}}')
    expect(PLAYER_WXML).toContain('catchtap="onOpenNotifications"')
  })

  it('0 条灰字；有未读时强调色 + 闪烁（复用 animate-uv-blink）', () => {
    expect(PLAYER_WXML).toContain("unreadCount > 0 ? 'text-accent animate-uv-blink' : 'opacity-50'")
    expect(PLAYER_WXML).toContain('justify-center')
  })

  it('未加入用户不显示通知入口，改为操作提示', () => {
    expect(PLAYER_WXML).toContain('wx:if="{{dockAccountJoined}}"')
    expect(PLAYER_WXML).toContain('wx:else')
    expect(PLAYER_WXML).toContain('{{copy.browseHint}}')
    expect(COPY.components.player.browseHint).toBe('滑动切换金句，点击单词发音，长按词典')
    expect(PLAYER).toContain('dockAccountJoined: info.accountJoined !== false')
    expect(PLAYER).toContain('accountJoined')
  })

  it('player 只收未读数并抛事件，不自己发请求 / 跳页；页面绑定后进通知中心', () => {
    expect(PLAYER).toContain('unreadCount: { type: Number, value: 0 }')
    expect(PLAYER).toContain("this.triggerEvent('opennotifications')")
    expect(PLAYER_WXML).not.toContain('fetchNotificationUnreadCount')
    expect(PAGE_WXML).toContain('unread-count="{{notificationUnreadCount}}"')
    expect(PAGE_WXML).toContain('bind:opennotifications="onOpenNotifications"')
    const at = PAGE.indexOf('onOpenNotifications() {')
    expect(at).toBeGreaterThan(-1)
    expect(PAGE.slice(at, at + 160)).toContain('openNotificationsPage()')
    expect(PAGE).toContain("import { openNotificationsPage } from '../../lib/challenges'")
  })

  it('未读数只在首页首次 / 身份变化 / 通知页标已读脏标记后拉；普通二级页返回不请求', () => {
    const onShow = PAGE.slice(PAGE.indexOf('  onShow() {'), PAGE.indexOf('  onHide() {'))
    expect(onShow).toContain("if (takeReturnRefresh('notifications')) this.refreshNotificationUnread()")
    expect(onShow).toContain('else this.syncNotificationUnreadForUser()')
    expect(PAGE).toContain("import { takeReturnRefresh } from '../../lib/return-refresh'")
    expect(PAGE).toContain('this.syncNotificationUnreadForUser()')
    expect(PAGE).toContain('fetchNotificationUnreadCount()')
    expect(PAGE).toContain('if (!uid) {')
    expect(PAGE).toContain('seq !== this.data.scratch.unreadSeq')
  })
})
