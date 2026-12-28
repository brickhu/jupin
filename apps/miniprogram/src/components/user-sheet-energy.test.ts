import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const WXML = read('user-sheet/user-sheet.wxml')
const TS = read('user-sheet/user-sheet.ts')

describe('用户面板 · 无限能量', () => {
  it('⭐ 头像右侧：百分比 + 小能量环；无限能量换成 100% + ∞', () => {
    expect(TS).toContain("energyText: display.infinite ? '100%' : display.text")
    expect(TS).toContain('energyInfinite: display.infinite')
    expect(WXML).toContain('name="mdi:infinity"')
    expect(WXML).toContain('src="{{energyRing}}"')
    expect(WXML).toContain('wx:if="{{energyInfinite}}"')
    expect(WXML).not.toContain('custom-class="bg-page-2"')
    expect(WXML).toContain('text-energy')
  })

  it('⭐ 能量入口在头像右侧，百分比与小环分开；环比原来的 40rpx 小（32rpx）', () => {
    expect(WXML).toContain('catchtap="onOpenEnergy"')
    expect(WXML).toContain('{{energyText}}')
    expect(WXML).toContain('w-1n h-1n')
    expect(WXML).not.toContain('width:40rpx')
  })

  it('⭐ 小面板不展示截止日', () => {
    expect(WXML).not.toContain('energyEndText')
  })
})
