import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const WXML = read('./user-sheet/user-sheet.wxml')
const TS = read('./user-sheet/user-sheet.ts')

/** 用户面板统计卡第一格（原能量位置）：标题「经验」（原积分）+ 当前经验数 + 彩色星形图标，点击进经验详情页 */
describe('用户面板 · 经验卡（原积分卡）', () => {
  it('⭐ 标题「经验」+ 数量 + 本地彩色星形图标（不再显示通知铃铛 / noticeCount）', () => {
    expect(WXML).toContain('label="{{copy.points}}"')
    expect(WXML).toContain('bindtap="onOpenPoints"')
    expect(WXML).toContain('{{pointsText}}')
    expect(WXML).toContain('<image class="w-1n h-1n shrink-0" src="/assets/points-star.svg" mode="aspectFit" />')
    expect(WXML).not.toContain('<text class="text-md leading-none">⭐</text>')
    expect(WXML).not.toContain('mdi:bell-outline')
    expect(WXML).not.toContain('noticeCount')
    expect(WXML).not.toContain('onNotice')
    expect(TS).not.toContain('noticeCount')
    expect(TS).toContain("pointsText: compactNumber(p?.points ?? 0)")
    expect(TS).toContain('pointsZero: (p?.points ?? 0) <= 0')
  })

  it('⭐ 点击后收起面板并进经验详情页', () => {
    expect(TS).toContain('openPointsPage')
    const at = TS.indexOf('onOpenPoints()')
    expect(at).toBeGreaterThan(-1)
    expect(TS.slice(at, at + 120)).toContain("this.triggerEvent('close')")
    expect(TS.slice(at, at + 120)).toContain('openPointsPage()')
  })
})
