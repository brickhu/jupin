import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const WXML = read('./user-sheet/user-sheet.wxml')
const TS = read('./user-sheet/user-sheet.ts')

/** 用户面板右上角：原通知铃铛位置换成当前积分数 + ⭐，点击进积分详情页（用户 2026-12-25 定） */
describe('用户面板 · 右上角积分入口', () => {
  it('⭐ 显示积分数量 + ⭐ emoji（不再显示通知铃铛 / noticeCount）', () => {
    expect(WXML).toContain('catchtap="onOpenPoints"')
    expect(WXML).toContain('{{pointsText}}')
    expect(WXML).toContain('⭐')
    expect(WXML).not.toContain('mdi:bell-outline')
    expect(WXML).not.toContain('noticeCount')
    expect(WXML).not.toContain('onNotice')
    expect(TS).not.toContain('noticeCount')
    expect(TS).toContain("pointsText: compactNumber(p?.points ?? 0)")
  })

  it('⭐ 点击后收起面板并进积分详情页', () => {
    expect(TS).toContain('openPointsPage')
    const at = TS.indexOf('onOpenPoints()')
    expect(at).toBeGreaterThan(-1)
    expect(TS.slice(at, at + 120)).toContain("this.triggerEvent('close')")
    expect(TS.slice(at, at + 120)).toContain('openPointsPage()')
  })
})
