import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const TS = read('./user-sheet/user-sheet.ts')
const WXML = read('./user-sheet/user-sheet.wxml')
const PAGE_INDEX = read('../pages/index/index.ts')
const CHALLENGES = read('../lib/challenges.ts')

/** 用户面板 · 「通知」入口已移除（用户 2026-12-28 定）：通知只留首页浏览态底部入口 */
describe('用户面板 · 通知入口已移除', () => {
  it('菜单里不再有通知项 / 未读数 / 未读文案', () => {
    expect(TS).not.toContain("key: 'notifications'")
    expect(TS).not.toContain('fetchNotificationUnreadCount')
    expect(TS).not.toContain('notificationUnreadCount')
    expect(TS).not.toContain("' 条未读'")
    expect(TS).not.toContain('mdi:bell-outline')
  })

  it('不再从面板跳通知页；首页底部入口仍是唯一入口', () => {
    expect(TS).not.toContain('openNotificationsPage')
    expect(TS).not.toContain("key === 'notifications'")
    expect(PAGE_INDEX).toContain('openNotificationsPage()')
    expect(CHALLENGES).toContain('export function openNotificationsPage')
    expect(CHALLENGES).toContain('ROUTES.notifications.url, ROUTES.notifications.route')
  })

  it('积分入口仍在（统计卡第一格）', () => {
    expect(WXML).toContain('bindtap="onOpenPoints"')
    expect(WXML).not.toContain('mdi:bell-outline')
  })
})
