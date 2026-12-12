import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const WXML = read('user-sheet/user-sheet.wxml')
const TS = read('user-sheet/user-sheet.ts')

describe('用户面板 · 无限能量', () => {
  it('⭐ 左侧 100%，右侧圆环换 ∞', () => {
    expect(TS).toContain("energyText: display.infinite ? '100%' : display.text")
    expect(TS).toContain('energyInfinite: display.infinite')
    expect(WXML).toContain("icon=\"{{energyInfinite ? 'mdi:infinity' : ''}}\"")
    expect(WXML).toContain("chart=\"{{energyInfinite ? '' : energyRing}}\"")
    expect(read('stats-block/stats-block.wxml')).toContain('name="{{icon}}"')
    expect(WXML).toContain('custom-class="bg-surface-strong"')
    expect(WXML).toContain('icon-class="text-energy"')
  })

  it('⭐ 小面板不展示截止日', () => {
    expect(WXML).not.toContain('energyEndText')
  })
})
