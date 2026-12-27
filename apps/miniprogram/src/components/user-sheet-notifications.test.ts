import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const TS = read('./user-sheet/user-sheet.ts')
const WXML = read('./user-sheet/user-sheet.wxml')
const CHALLENGES = read('../lib/challenges.ts')

/** 全局用户面板的「通知」入口（prd §7.13）：铃铛菜单 + 未读数 + 点开进通知中心 */
describe('用户面板 · 通知入口', () => {
  it('菜单第一项是通知：铃铛图标 + 文案，右侧显示 N 条未读', () => {
    expect(TS).toContain("{ key: 'notifications', icon: 'mdi:bell-outline', text: '通知' }")
    expect(TS).toContain('fetchNotificationUnreadCount()')
    expect(TS).toContain("this.data.notificationUnreadCount + ' 条未读'")
    /** 未读为 0 时返回空串 —— 不画「0 条未读」 */
    expect(TS).toContain("this.data.notificationUnreadCount > 0")
    expect(TS).toContain('notificationUnreadCount: 0')
  })

  it('点通知 → 先收面板，再进通知中心（统一 goOnce 门禁）', () => {
    expect(TS).toContain('openNotificationsPage()')
    const branch = TS.indexOf("if (key === 'notifications')")
    expect(branch).toBeGreaterThan(-1)
    expect(TS.slice(branch, branch + 90)).toContain('openNotificationsPage()')
    expect(CHALLENGES).toContain('export function openNotificationsPage')
    expect(CHALLENGES).toContain('ROUTES.notifications.url, ROUTES.notifications.route')
  })

  it('右上角积分入口保持不变（通知铃铛没有挤回头部）', () => {
    expect(WXML).toContain('catchtap="onOpenPoints"')
    expect(WXML).not.toContain('mdi:bell-outline')
  })
})
