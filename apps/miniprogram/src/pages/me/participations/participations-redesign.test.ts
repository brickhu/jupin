import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const PAGE = read('./participations.ts')
const WXML = read('./participations.wxml')
const PAGE_JSON = JSON.parse(read('./participations.json')) as {
  usingComponents?: Record<string, string>
}

describe('我的跟读 · 复刻听读排行榜横向 swiper 版式', () => {
  it('整屏固定 + 横向 swiper，不再使用纵向列表', () => {
    expect(WXML).toContain('h-screen overflow-hidden')
    expect(WXML).toContain('<swiper class="h-full" current="{{current}}" duration="300" bindchange="onSwiperChange">')
    expect(WXML).toContain('<view class="h-full box-border px-5">')
    expect(WXML).toContain('current + 1')
    expect(WXML).not.toContain('<scroll-view')
  })

  it('直接复用排行榜的 leaderboard-card 参与卡，并注册同一批交互组件', () => {
    expect(WXML.match(/<leaderboard-card/g)?.length).toBe(1)
    expect(PAGE_JSON.usingComponents?.['leaderboard-card']).toBe('/components/leaderboard-card/leaderboard-card')
    expect(PAGE_JSON.usingComponents?.['word-score-sheet']).toBe('/components/word-score-sheet/word-score-sheet')
    expect(PAGE_JSON.usingComponents?.['word-speak-toast']).toBe('/components/word-speak-toast/word-speak-toast')
    expect(PAGE_JSON.usingComponents?.['score-card']).toBeUndefined()
    expect(WXML).toContain('bind:wordtap="onWordPlay"')
    expect(WXML).toContain('bind:wordlongpress="onWordLongPress"')
    expect(WXML).toContain('bind:like="onLike"')
  })

  it('数据映射复用排行榜同一套 leaderboardCardOf / leaderboardSentenceOf / myStandingOf', () => {
    expect(PAGE).toContain('leaderboardCardOf(')
    expect(PAGE).toContain('leaderboardSentenceOf(')
    expect(PAGE).toContain('myStandingOf(')
    expect(PAGE).toContain('recordTextOf(')
    expect(PAGE).toContain('fetchParticipations()')
  })

  it('底部状态行与主按钮：最佳战绩 / 回首页锁定当前句', () => {
    expect(WXML).toContain('onStatusTap')
    expect(WXML).toContain('onChallengeTap')
    expect(WXML).toContain('{{myText}}')
    expect(WXML).toContain('{{ctaText}}')
    expect(PAGE).toContain('ROUTES.personalBest.url')
    expect(PAGE).toContain('backToHome(row.articleId)')
  })

  it('切换卡片 / 重试会更新当前卡与点赞状态，空态保留原提示', () => {
    expect(PAGE).toContain('onSwiperChange')
    expect(PAGE).toContain('onPrevTap')
    expect(PAGE).toContain('onNextTap')
    expect(PAGE).toContain('syncCurrentLike(')
    expect(PAGE).toContain('setParticipationLike(')
    expect(WXML).toContain('{{copy.noParticipations}}')
    expect(WXML).toContain('{{copy.retry}}')
  })
})
