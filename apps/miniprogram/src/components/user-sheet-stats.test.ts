import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const WXML = read('user-sheet/user-sheet.wxml')
const TS = read('user-sheet/user-sheet.ts')

describe('用户面板 · 三张统计卡', () => {
  it('⭐ 饼干 / 连战用图标，不用 emoji', () => {
    expect(WXML).toContain('src="/assets/cookie.svg"')
    expect(WXML).toContain('src="/assets/fire.svg"')
    expect(WXML).not.toContain('🍪')
    expect(WXML).not.toContain('🔥')
  })

  it('⭐ 0 值统一降到 50% 透明度', () => {
    expect(TS).toContain('energyZero')
    expect(TS).toContain('cookiesZero')
    expect(TS).toContain('streakZero')
    expect(WXML).toContain("value-class=\"{{energyZero ? 'opacity-50' : ''}}\"")
    expect(WXML).toContain("value-class=\"{{cookiesZero ? 'opacity-50' : ''}}\"")
    expect(WXML).toContain("value-class=\"{{streakZero ? 'opacity-50' : ''}}\"")
  })
})
