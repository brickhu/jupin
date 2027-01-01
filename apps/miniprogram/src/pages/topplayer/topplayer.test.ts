import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { COPY, TERMS } from '../../copy/zh-CN'
import { SITE_LEADERBOARD_TABS, pointsLeaderboardRows } from './lib/site-leaderboard-view'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const PAGE = read('./index.ts')
const WXML = read('./index.wxml')
const PAGE_JSON = JSON.parse(read('./index.json')) as {
  usingComponents?: Record<string, string>
}
const APP = JSON.parse(read('../../app.json')) as {
  subpackages: { root: string; pages: string[] }[]
}
const ROUTE = read('../../lib/app-routes.ts')
const INDEX = read('../index/index.ts')
const CATEGORY = read('../../components/category-sheet/category-sheet.ts')
const CLIENT = read('../../lib/api/client.ts')

describe('经验排行榜 = 用户积分榜（日榜 / 周榜 / 月榜 / 总榜）', () => {
  it('顶部四榜顺序与文案：日榜 / 周榜 / 月榜 / 总榜（不再有连战 / 参与 / 饼干榜）', () => {
    expect(SITE_LEADERBOARD_TABS.map((t) => t.label)).toEqual(['日榜', '周榜', '月榜', '总榜'])
    expect(SITE_LEADERBOARD_TABS.map((t) => t.key)).toEqual(['day', 'week', 'month', 'total'])
    expect(WXML).toContain('{{item.label}}')
    expect(WXML).toContain('{{hintText}}')
    expect(WXML).toContain('bindtap="onTabTap"')
    expect(PAGE).toContain("const DEFAULT_PERIOD: SiteLeaderboardPeriod = 'day'")
    expect(WXML).not.toContain('连战')
    expect(WXML).not.toContain('饼干')
    expect(PAGE).not.toContain('连战')
    expect(PAGE).not.toContain('饼干')
  })

  it('四榜共用积分榜接口并支持切换缓存与作废在飞请求', () => {
    expect(PAGE).toContain('fetchPointsLeaderboard(')
    expect(PAGE).toContain("v === 'day'")
    expect(PAGE).toContain('boards')
    expect(PAGE).toContain('generation')
    expect(CLIENT).toContain('/api/leaderboards/points')
    expect(CLIENT).not.toContain('/api/leaderboards/streak')
    expect(CLIENT).not.toContain('/api/leaderboards/participation')
    expect(CLIENT).not.toContain('/api/leaderboards/cookies')
  })

  it('公开只读页：名次 / 头像 / 昵称 / 积分值 + 箭头；点行去用户主页', () => {
    expect(WXML).toContain('src="{{item.avatar}}"')
    expect(WXML).toContain('{{item.nickname}}')
    expect(WXML).toContain('{{item.valueText}}')
    expect(WXML).toContain('{{item.rank}}')
    expect(WXML).toContain('bindtap="onRowTap"')
    expect(PAGE).toContain('ROUTES.profileHome.url')
    expect(PAGE).toContain("'?u='")
    expect(WXML).toContain('bindtap="onRetry"')
    expect(WXML).toContain('{{emptyText}}')
    expect(WXML).not.toContain('即将上线')
    expect(PAGE).not.toContain('ensureAuthed')
  })

  it('页面在分包里注册，导航栏 / 箭头图标组件已声明', () => {
    expect(PAGE_JSON.usingComponents?.['nav-bar']).toBe('/components/nav-bar/nav-bar')
    expect(PAGE_JSON.usingComponents?.['ui-icon']).toBe('/components/ui-icon/ui-icon')
    const pkg = APP.subpackages.find((p) => p.root === 'pages/topplayer')
    expect(pkg?.pages).toContain('index')
    expect(ROUTE).toContain("topPlayers: { url: '/pages/topplayer/index'")
  })

  it('页面标题与入口都叫「经验排行榜」，不再弹「即将上线」', () => {
    expect(COPY.pages.topplayerIndex.siteLeaderboard).toBe('经验排行榜')
    expect(COPY.messages.components.categorySheet.otherMenusText).toBe('经验排行榜')
    expect(WXML).toContain('title="{{copy.siteLeaderboard}}"')
    expect(CATEGORY).toContain("key: 'leaderboard'")
    expect(CATEGORY).toContain('text: COPY.messages.components.categorySheet.otherMenusText')
    expect(CATEGORY).not.toContain("text: '全站排行榜'")
    expect(INDEX).toContain('onOpenLeaderboard()')
    expect(INDEX).toContain('go(ROUTES.topPlayers.url)')
    expect(INDEX).not.toContain('全站排行榜即将上线')
  })
})

describe('经验排行榜行视图映射', () => {
  it('显示「N 积分」，并列名次与头像地址原样带入，没起名兜底「挑战者」', () => {
    const rows = pointsLeaderboardRows([
      { rank: 1, userId: 7, nickname: 'Ada', avatarUrl: null, avatarSrc: 'a.png', points: 1280 },
      { rank: 2, userId: 8, nickname: null as unknown as string, avatarUrl: null, avatarSrc: 'b.png', points: 0 },
    ])
    expect(rows[0]).toEqual({
      rank: 1,
      userId: 7,
      nickname: 'Ada',
      avatar: 'a.png',
      valueText: '1280 ' + TERMS.points,
    })
    expect(rows[1]?.nickname).toBe('挑战者')
    expect(rows[1]?.valueText).toBe('0 ' + TERMS.points)
  })
})
