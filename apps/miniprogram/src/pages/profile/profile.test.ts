import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'profile.wxml')
const TS = read(DIR + 'profile.ts')

/** 个人主页上的积分（prd §7.6a）：只增不减的参与累积，独立于饼干（不可花、不读饼干流水） */
describe('个人主页 · 积分展示', () => {
  it('页面显示积分，数据来自公开主页响应的 points', () => {
    expect(WXML).toContain('{{pointsText}}')
    expect(WXML).toContain('只增不减、不可花')
    expect(TS).toContain('pointsText: compactNumber(p.points)')
  })

  it('积分不放进可点进「我的饼干」的 cookieRows 里', () => {
    const rows = TS.slice(TS.indexOf('function toCookieRows'), TS.indexOf('Page({'))
    expect(rows).not.toContain('积分')
    const pointsRow = WXML.slice(WXML.indexOf('{{pointsText}}') - 500, WXML.indexOf('{{pointsText}}'))
    expect(pointsRow).not.toContain('onOpenCookies')
  })
})
