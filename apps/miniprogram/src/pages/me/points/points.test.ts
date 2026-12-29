import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'points.ts')
const WXML = read(DIR + 'points.wxml')
const JSON_SRC = JSON.parse(read(DIR + 'points.json')) as {
  usingComponents?: Record<string, string>
  enablePullDownRefresh?: boolean
}

/** 积分详情页（prd §7.6a；用户 2026-12-25 定）：总数 + 只增流水 */
describe('积分详情页', () => {
  it('⭐ 顶部总数 + 口径说明（只增不减、不可花）；流水复用共享 ledger-item', () => {
    expect(WXML).toContain('{{pointsText}}')
    expect(WXML).toContain('⭐')
    expect(WXML).toContain('{{copy.pointsRule}}')
    expect(WXML).toContain('<ledger-item')
    expect(WXML).toContain('{{copy.pointsLedger}}')
    expect(JSON_SRC.usingComponents?.['ledger-item']).toBe('/pages/me/components/ledger-item/ledger-item')
    expect(JSON_SRC.usingComponents?.['nav-bar']).toBe('/components/nav-bar/nav-bar')
    expect(JSON_SRC.enablePullDownRefresh).toBe(true)
  })

  it('⭐ 拉 /api/user/points，支持加载更早（游标 = 最后一条 id）、失败重试与空态', () => {
    expect(TS).toContain('fetchPoints()')
    expect(TS).toContain('fetchPoints(last.id)')
    expect(TS).toContain('toPointLedgerRow(item)')
    expect(WXML).toContain('bindtap="onMore"')
    expect(WXML).toContain('bindtap="onRetry"')
    expect(WXML).toContain('{{copy.noPointsLedger}}')
    expect(WXML).toContain('copy.loadEarlier')
    expect(TS).toContain('onShow()')
    expect(TS).toContain('onPullDownRefresh()')
    expect(TS).toContain('hasMore: res.nextBefore !== null')
  })
})
