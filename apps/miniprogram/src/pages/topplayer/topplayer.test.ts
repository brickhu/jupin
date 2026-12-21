import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  SITE_LEADERBOARD_TABS,
  cookieLeaderboardRows,
  participationLeaderboardRows,
  streakLeaderboardRows,
} from '../../lib/site-leaderboard-view'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const PAGE = read('./index.ts')
const WXML = read('./index.wxml')
const PAGE_JSON = JSON.parse(read('./index.json')) as {
  usingComponents?: Record<string, string>
}
const APP = JSON.parse(read('../../app.json')) as {
  subpackages: { root: string; pages: string[] }[]
}
const ROUTE = read('../../lib/route.ts')
const INDEX = read('../index/index.ts')
const CATEGORY = read('../../components/category-sheet/category-sheet.ts')
const CLIENT = read('../../lib/api/client.ts')

describe('全站排行榜页（Figma 1569:6459）', () => {
  it('顶部三榜顺序与文案：🔥 连战最久 / 📖 参与最多 / 🍪 饼干最多', () => {
    expect(SITE_LEADERBOARD_TABS.map((t) => `${t.emoji} ${t.label}`)).toEqual([
      '🔥 连战最久',
      '📖 参与最多',
      '🍪 饼干最多',
    ])
    expect(SITE_LEADERBOARD_TABS.map((t) => t.key)).toEqual(['streak', 'participation', 'cookies'])
    expect(WXML).toContain('{{item.emoji}}')
    expect(WXML).toContain('{{item.label}}')
    expect(WXML).toContain('bindtap="onTabTap"')
  })

  it('三榜各自调对应公开接口，并支持切换缓存与作废在飞请求', () => {
    expect(PAGE).toContain('fetchStreakLeaderboard(')
    expect(PAGE).toContain('fetchParticipationLeaderboard(')
    expect(PAGE).toContain('fetchCookieLeaderboard(')
    expect(PAGE).not.toContain('fetchAverageLeaderboard')
    expect(PAGE).toContain('boards')
    expect(PAGE).toContain('generation')
    expect(CLIENT).toContain('/api/leaderboards/streak')
    expect(CLIENT).toContain('/api/leaderboards/participation')
    expect(CLIENT).not.toContain('/api/leaderboards/average')
    expect(CLIENT).toContain('/api/leaderboards/cookies')
  })

  it('公开只读页：名次 / 头像 / 昵称 / 指标值 + 箭头；点行去用户主页', () => {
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

  it('入口从分类面板「排行榜」进入，不再弹「即将上线」', () => {
    expect(CATEGORY).toContain("key: 'leaderboard'")
    expect(CATEGORY).toContain("text: '排行榜'")
    expect(CATEGORY).not.toContain("text: '全站排行榜'")
    expect(INDEX).toContain('onOpenLeaderboard()')
    expect(INDEX).toContain('go(ROUTES.topPlayers.url)')
    expect(INDEX).not.toContain('全站排行榜即将上线')
  })
})

describe('全站排行榜行视图映射', () => {
  it('连战榜显示「N天」，并列名次与头像地址原样带入', () => {
    const rows = streakLeaderboardRows([
      { rank: 1, userId: 7, nickname: 'Ada', avatarUrl: null, avatarSrc: 'a.png', streakDays: 185 },
      { rank: 2, userId: 8, nickname: null as unknown as string, avatarUrl: null, avatarSrc: 'b.png', streakDays: 0 },
    ])
    expect(rows[0]).toEqual({
      rank: 1,
      userId: 7,
      nickname: 'Ada',
      avatar: 'a.png',
      valueText: '185天',
    })
    expect(rows[1]?.nickname).toBe('挑战者')
    expect(rows[1]?.valueText).toBe('0天')
  })

  it('参与次数榜显示「N次」（逐次计数）；饼干榜显示数量 + 饼干符号', () => {
    const participation = participationLeaderboardRows([
      {
        rank: 1,
        userId: 1,
        nickname: 'A',
        avatarUrl: null,
        avatarSrc: 'a.png',
        participationCount: 120,
      },
    ])
    expect(participation[0]?.valueText).toBe('120次')

    const cookies = cookieLeaderboardRows([
      { rank: 1, userId: 2, nickname: 'B', avatarUrl: null, avatarSrc: 'b.png', cookies: 1280 },
    ])
    expect(cookies[0]?.valueText).toBe('1280🍪')
  })
})
