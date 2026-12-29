import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const WXML = read('user-sheet/user-sheet.wxml')
const TS = read('user-sheet/user-sheet.ts')

describe('用户面板 · 三张统计卡', () => {
  it('⭐ 第一张是经验（原积分）（标题 + 数量 + 彩色星形图标），能量已移到头像右侧', () => {
    expect(WXML).toContain('label="{{copy.points}}"')
    expect(WXML).toContain('value="{{pointsText}}"')
    expect(WXML).toContain('bindtap="onOpenPoints"')
    expect(WXML).toContain('src="/assets/points-star.svg"')
    expect(WXML).not.toContain('<text class="text-md leading-none">⭐</text>')
    expect(WXML).not.toContain('label="能量"')
  })

  it('⭐ 三张卡都用图标，经验不再用 emoji', () => {
    expect(WXML).toContain('src="/assets/cookie.svg"')
    expect(WXML).toContain('src="/assets/fire.svg"')
    expect(WXML).toContain('src="/assets/points-star.svg"')
    expect(WXML).not.toContain('🍪')
    expect(WXML).not.toContain('🔥')
    expect(WXML).not.toContain('<text class="text-md leading-none">⭐</text>')
    /** 彩色 SVG 保持原样：128 画布 + 三色路径（不套单色 mask），与 .icons.json 的 points-star 一致 */
    const star = read('../assets/points-star.svg')
    expect(star).toContain('viewBox="0 0 128 128"')
    for (const color of ['#fdd835', '#ffff8d', '#f4b400']) expect(star).toContain(color)
  })

  it('⭐ 0 值统一降到 50% 透明度', () => {
    expect(TS).toContain('pointsZero')
    expect(TS).toContain('cookiesZero')
    expect(TS).toContain('streakZero')
    expect(WXML).toContain("value-class=\"{{pointsZero ? 'opacity-50' : ''}}\"")
    expect(WXML).toContain("value-class=\"{{cookiesZero ? 'opacity-50' : ''}}\"")
    expect(WXML).toContain("value-class=\"{{streakZero ? 'opacity-50' : ''}}\"")
  })
})
