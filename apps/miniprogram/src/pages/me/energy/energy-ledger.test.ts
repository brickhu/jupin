import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ 能量流水独立页 + 共享流水条目组件（用户 2026-12-18）：
 *   · 能量页不再内嵌流水列表，底部只有入口 → `go(ROUTES.energyLedger.url)`；
 *   · 新页 `pages/me/energy/ledger` 走同一份 fetchEnergy 游标翻页，展示行由 `<ledger-item>` 渲染；
 *   · 饼干流水（cookies 页）与能量流水（ledger 页）用**同一个组件**（pages/me/components/ledger-item），
 *     两页 json 都必须登记它（component-registration.test 也会查）。
 */
const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (rel: string) => readFileSync(DIR + rel, 'utf-8')
const ENERGY_TS = read('energy.ts')
const ENERGY_WXML = read('energy.wxml')
const LEDGER_TS = read('ledger.ts')
const LEDGER_WXML = read('ledger.wxml')
const LEDGER_JSON = JSON.parse(read('ledger.json')) as { usingComponents?: Record<string, string> }
const COOKIES_WXML = read('../cookies/cookies.wxml')
const COOKIES_JSON = JSON.parse(read('../cookies/cookies.json')) as { usingComponents?: Record<string, string> }
const ITEM_TS = read('../components/ledger-item/ledger-item.ts')
const ITEM_WXML = read('../components/ledger-item/ledger-item.wxml')
const ITEM_JSON = JSON.parse(read('../components/ledger-item/ledger-item.json')) as { component?: boolean; styleIsolation?: string }
const ROUTE = read('../../../lib/app-routes.ts')
const APP = JSON.parse(read('../../../app.json')) as { subpackages?: { root: string; pages: string[] }[] }

describe('能量流水 · 独立页面', () => {
  it('页面已在 app.json 的 pages/me 分包登记，ROUTES 有 energyLedger（唯一路径来源）', () => {
    const me = APP.subpackages?.find((p) => p.root === 'pages/me')
    expect(me?.pages).toContain('energy/ledger')
    expect(ROUTE).toContain("energyLedger: { url: '/pages/me/energy/ledger', route: 'pages/me/energy/ledger' }")
  })

  it('能量页只留底部入口；点击走 go(ROUTES.energyLedger.url)，不再内嵌流水列表 / 分页', () => {
    expect(ENERGY_WXML).toContain('bindtap="onOpenLedger"')
    expect(ENERGY_WXML).toContain('能量流水')
    expect(ENERGY_WXML).not.toContain('wx:for="{{rows}}"')
    expect(ENERGY_WXML).not.toContain('bindtap="onMore"')
    expect(ENERGY_TS).toContain('onOpenLedger() {\n    void go(ROUTES.energyLedger.url)\n  }')
    expect(ENERGY_TS).not.toContain('async onMore()')
    expect(ENERGY_TS).not.toContain('LedgerRow')
  })

  it('流水页：用 ledger-item 渲染；游标翻页 before=最后一条 id；有空态 / 重试 / 下拉刷新', () => {
    expect(LEDGER_JSON.usingComponents?.['ledger-item']).toBe('/pages/me/components/ledger-item/ledger-item')
    expect(LEDGER_JSON.usingComponents?.['nav-bar']).toBe('/components/nav-bar/nav-bar')
    expect(LEDGER_WXML).toContain('<ledger-item wx:for="{{rows}}" wx:key="id"')
    expect(LEDGER_WXML).toContain('label="{{item.label}}"')
    expect(LEDGER_WXML).toContain('time="{{item.timeText}}"')
    expect(LEDGER_WXML).toContain('delta="{{item.deltaText}}"')
    expect(LEDGER_WXML).toContain('income="{{item.income}}"')
    expect(LEDGER_TS).toContain('const res = await fetchEnergy(last.id)')
    expect(LEDGER_TS).toContain('hasMore: res.nextBefore !== null')
    expect(LEDGER_TS).toContain('onPullDownRefresh()')
    expect(LEDGER_WXML).toContain('{{copy.noEnergyLedger}}')
    // reason 文案映射在这一页（能量页不再有）
    expect(LEDGER_TS).toContain('ad_reward: COPY.messages.pages.meEnergyLedger.reasonTextAdReward')
    expect(ENERGY_TS).not.toContain('ad_reward')
  })
})

describe('购买无限能量包 · 能量流水里的权益条目', () => {
  it('reason infinite_pass → 「购买无限能量包」；delta=0 显示 ∞、绿色入账', () => {
    expect(LEDGER_TS).toContain('infinite_pass: COPY.messages.common.buyInfinitePass')
    expect(LEDGER_TS).toContain("if (item.reason === 'infinite_pass')")
    expect(LEDGER_TS).toContain("deltaText: '∞'")
    expect(LEDGER_TS).toContain('income: true')
  })
})

describe('流水条目 · 饼干流水与能量流水共享组件', () => {
  it('饼干流水页也换成 <ledger-item> 并在 cookies.json 登记（不再自己写行模板）', () => {
    expect(COOKIES_WXML).toContain('<ledger-item wx:for="{{rows}}" wx:key="id"')
    expect(COOKIES_WXML).toContain('delta="{{item.deltaText}}"')
    expect(COOKIES_WXML).not.toContain('<text class="text-md font-medium')
    expect(COOKIES_JSON.usingComponents?.['ledger-item']).toBe('/pages/me/components/ledger-item/ledger-item')
    // 两页的条目来自同一个组件
    expect(COOKIES_JSON.usingComponents?.['ledger-item']).toBe(LEDGER_JSON.usingComponents?.['ledger-item'])
  })

  it('组件字段 label / time / delta / income；入账绿、出账红；apply-shared', () => {
    expect(ITEM_JSON.component).toBe(true)
    expect(ITEM_JSON.styleIsolation).toBe('apply-shared')
    for (const k of ['label', 'time', 'delta', 'income']) expect(ITEM_TS).toContain(k + ': {')
    expect(ITEM_WXML).toContain('{{label}}')
    expect(ITEM_WXML).toContain('{{time}}')
    expect(ITEM_WXML).toContain('{{delta}}')
    expect(ITEM_WXML).toContain("income ? 'text-success' : 'text-error'")
    // 组件不碰业务：没有接口调用 / reason 映射
    expect(ITEM_TS).not.toContain('fetch')
    expect(ITEM_TS).not.toContain('REASON_TEXT')
  })
})
