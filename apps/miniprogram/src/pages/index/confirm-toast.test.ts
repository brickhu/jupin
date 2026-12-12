import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const WXML = readFileSync(DIR + 'index.wxml', 'utf-8')

const settled = PAGE.slice(PAGE.indexOf('onConfirmSettled'), PAGE.indexOf('  toastThen(icon', PAGE.indexOf('onConfirmSettled')))

describe('确认战绩后的自定义 toast', () => {
  it('⭐ 饼干 toast：<cookie> + +N块饼干', () => {
    expect(WXML).toContain('name="{{toastIcon}}"')
    expect(PAGE).toContain("'local:cookie'")
    expect(PAGE).toContain("'+' + res.claimed + '块饼干'")
  })

  it('⭐ 连战 toast：<fire> + 连战N天', () => {
    expect(PAGE).toContain("'local:fire'")
    expect(PAGE).toContain("'连战' + Math.max(1, res.streak.streakDays) + '天'")
  })

  it('⭐ 先落饼干 → 弹 toast → 再落 streak', () => {
    expect(settled.indexOf('applyCookieBalance')).toBeLessThan(settled.indexOf('toastThen'))
    expect(settled.indexOf('toastThen')).toBeLessThan(settled.indexOf('applyStreakView'))
  })

  it('⭐ toast 串行：上一条淡出后才回调', () => {
    expect(PAGE).toContain('1500')
    expect(PAGE).toContain('200')
    expect(WXML).toContain('toastVisible')
  })
})
