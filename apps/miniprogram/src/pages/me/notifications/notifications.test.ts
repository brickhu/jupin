import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'notifications.ts')
const WXML = read(DIR + 'notifications.wxml')
const JSON_SRC = JSON.parse(read(DIR + 'notifications.json')) as {
  usingComponents?: Record<string, string>
  enablePullDownRefresh?: boolean
}
const APP = JSON.parse(read(DIR + '../../../app.json')) as {
  subpackages?: { root: string; pages: string[] }[]
}
const ROUTES = read(DIR + '../../../lib/app-routes.ts')

/** 通知中心页（prd §7.13）：倒序列表 + 未读数 + 点击已读并跳转 + 全部已读 + 分页 */
describe('通知中心页', () => {
  it('在 pages/me 分包里声明，导航栏 + 下拉刷新齐全', () => {
    const me = APP.subpackages?.find((p) => p.root === 'pages/me')
    expect(me?.pages).toContain('notifications/notifications')
    expect(JSON_SRC.usingComponents?.['nav-bar']).toBe('/components/nav-bar/nav-bar')
    expect(JSON_SRC.enablePullDownRefresh).toBe(true)
    expect(ROUTES).toContain("notifications: {")
    expect(ROUTES).toContain("url: '/pages/me/notifications/notifications'")
    expect(WXML).toContain('<nav-bar id="nav" title="{{copy.notifications}}" />')
  })

  it('列表行：头像 / 文案 / 原文 / 相对时间；未读红点在日期后，已读无红点、无底色区分', () => {
    expect(WXML).toContain('wx:for="{{rows}}"')
    expect(WXML).toContain('src="{{item.avatarSrc}}"')
    expect(WXML).toContain('{{item.actorName}}')
    expect(WXML).toContain('{{item.actionText}}')
    expect(WXML).toContain('{{item.quoteText}}')
    expect(WXML).toContain('{{item.timeText}}')
    expect(WXML).toContain('wx:if="{{!item.read}}"')
    const timeAt = WXML.indexOf('{{item.timeText}}')
    expect(WXML.indexOf('wx:if="{{!item.read}}"')).toBeGreaterThan(timeAt)
    expect(WXML.match(/wx:if="\{\{!item\.read\}\}"/g)?.length).toBe(1)
    expect(WXML).not.toContain("item.read ? '' : 'bg-page-1'")
    expect(WXML).not.toContain('头像右上角红点')
    expect(WXML).not.toContain("item.kind ===")
  })

  it('没有未读时不显示顶部提示；有未读时才显示未读数和全部已读', () => {
    expect(WXML).not.toContain('没有未读通知')
    expect(WXML).toContain('<view wx:if="{{unreadCount > 0}}" class="flex items-center justify-between mt-2 mb-3">')
    expect(WXML).toContain('{{unreadCount}} {{copy.unreadSuffix}}')
  })

  it('取数：首屏 fetchNotifications() / 续页 fetchNotifications(cursor) / 头像换址 / 游标', () => {
    expect(TS).toContain('fetchNotifications()')
    expect(TS).toContain('fetchNotifications(cursor)')
    expect(TS).toContain('attachAvatarSrc(res.items.map(notificationRowOf))')
    expect(TS).toContain('nextCursor')
    expect(TS).toContain('onReachBottom()')
    expect(WXML).toContain('bindtap="onMore"')
    expect(WXML).toContain('copy.loadEarlierNotifications')
  })

  it('点一条：乐观标已读（ids:[id]）后按目标跳转；home 目标回首页并锁定；失败不挡跳转', () => {
    expect(TS).toContain('markNotificationsRead({ ids: [row.id] })')
    expect(TS).toContain('rows[index] = { ...row, read: true }')
    expect(TS).toContain('if (row.homeArticleId)')
    expect(TS).toContain('backToHome(row.homeArticleId)')
    expect(TS).toContain('void go(row.url)')
    expect(TS).toContain('markNotificationsRead({ ids: [row.id] })')
    expect(TS).toContain("markReturnRefresh('notifications')")
  })

  it('全部已读：markNotificationsRead({ all: true })，并把行都画成已读', () => {
    expect(TS).toContain('markNotificationsRead({ all: true })')
    expect(TS).toContain("markReturnRefresh('notifications')")
    expect(WXML).toContain('bindtap="onReadAll"')
    expect(WXML).toContain('全部已读')
    expect(TS).toContain('rows: this.data.rows.map((r) => (r.read ? r : { ...r, read: true }))')
  })

  it('空态 / 加载中 / 错误重试 / 下拉刷新都在', () => {
    expect(WXML).toContain('{{copy.noNotifications}}')
    expect(WXML).toContain('<page-loading wx:if="{{loading && rows.length === 0}}" />')
    expect(WXML).toContain('bindtap="onRetry"')
    expect(TS).toContain('onPullDownRefresh()')
    expect(TS).toContain('onRetry()')
  })
})
