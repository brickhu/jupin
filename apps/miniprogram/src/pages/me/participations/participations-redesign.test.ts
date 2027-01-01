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
    expect(WXML).toContain('<swiper class="h-full" current="{{current}}" duration="300"')
    expect(WXML).toContain('bindtransition="onSwiperTransition" bindchange="onSwiperChange"')
    expect(WXML).toContain('bindanimationfinish="onSwiperAnimFinish"')
    expect(WXML).toContain('<view class="h-full box-border px-5">')
    expect(WXML).toContain('{{position}}')
    expect(WXML).not.toContain('<scroll-view')
  })

  it('⭐ 首屏加载只留导航栏 + spinner，不先渲染空态（避免「还没有参与过」闪一下）', () => {
    expect(WXML).toContain('<page-loading wx:if="{{loading && rows.length === 0}}" />')
    const navAt = WXML.indexOf('<nav-bar')
    const navEnd = WXML.indexOf('/>', navAt) + 2
    const tag = '<page-loading wx:if="{{loading && rows.length === 0}}" />'
    const loadAt = WXML.indexOf(tag, navEnd)
    expect(loadAt).toBeGreaterThan(navEnd)
    expect(
      WXML.slice(navEnd, loadAt)
        .replace(/<!--[\s\S]*?-->/g, '')
        .trim(),
    ).toBe('')
    expect(WXML.slice(loadAt + tag.length).trimStart().startsWith('<block wx:else>')).toBe(true)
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
    /** 我的录音走本人提交通道：关闭榜单收听也能回听 */
    expect(WXML).toContain('submissionId="{{item.submissionId}}"')
    expect(WXML).toContain('requireAuth="{{false}}"')
    expect(WXML).toContain('submission-id="{{wordScore.submissionId}}"')
    expect(PAGE).toContain('fetchSubmissionAudio')
    expect(PAGE).toContain('submissionId: r.bestSubmissionId ??')
    /** 切卡自动播放：当前卡 autoplay，滑屏开始停旧并作废取音，新卡 loading → 播放 */
    expect(WXML).toContain('autoplay="{{current === index}}"')
    expect(PAGE).toContain('onSwiperTransition(')
    expect(PAGE).toContain('stopUserVoiceChannel()')
    expect(PAGE).toContain('this.setData({\n      current,')
  })

  it('数据映射复用排行榜同一套 leaderboardCardOf / leaderboardSentenceOf，状态行用累计挑战次数', () => {
    expect(PAGE).toContain('leaderboardCardOf(')
    expect(PAGE).toContain('leaderboardSentenceOf(')
    expect(PAGE).toContain('myChallengeCountTextOf(')
    expect(PAGE).not.toContain('myStandingOf(')
    expect(PAGE).toContain('recordTextOf(')
    expect(PAGE).toContain('fetchParticipations({ limit: PAGE_SIZE, offset: 0 })')
  })

  it('⭐ 每页 20 条，滑动接近末尾自动续页，不一次加载全部', () => {
    expect(PAGE).toContain('const PAGE_SIZE = 20')
    expect(PAGE).toContain('fetchParticipations({ limit: PAGE_SIZE, offset })')
    expect(PAGE).toContain('async loadMore()')
    expect(PAGE).toContain('current >= this.data.rows.length - 3')
    expect(PAGE).toContain('await this.loadMore()')
    expect(PAGE).toContain('total: Number(res.total) || rows.length')
    expect(PAGE).toContain('trimParticipationWindow(')
    expect(PAGE).toContain('async loadPrev()')
    expect(PAGE).toContain('this.windowOffset')
    expect(PAGE).toContain('current <= 2 && this.windowOffset > 0')
    expect(PAGE).toContain('position: this.windowOffset + current + 1')
  })

  it('底部状态行只展示累计挑战次数 + 箭头，仍可进入最佳战绩；主按钮回首页锁定当前句', () => {
    expect(WXML).toContain('onStatusTap')
    expect(WXML).toContain('onChallengeTap')
    expect(WXML).toContain('{{myText}}')
    expect(WXML).toContain('{{ctaText}}')
    expect(WXML).toContain('name="mdi:chevron-right"')
    expect(WXML).not.toContain('local:checked')
    expect(PAGE).toContain('ROUTES.personalBest.url')
    expect(PAGE).toContain('backToHome(row.articleId)')
  })

  it('⭐ 主按钮下方显示当前句「累计N人跟读」，随切卡更新并点击回首页锁定当前句', () => {
    expect(PAGE).toContain('sentenceReadersTextOf(r)')
    expect(PAGE).toContain('readerCountText: sentenceReadersTextOf(r)')
    expect(WXML).toContain('{{readerCountText}}')
    expect(WXML.indexOf('{{readerCountText}}')).toBeGreaterThan(WXML.indexOf('{{ctaText}}'))
    const tail = WXML.slice(WXML.indexOf('{{ctaText}}'))
    expect(tail).toContain('bindtap="onChallengeTap"')
    expect(tail).toContain('flex-none mt-[46rpx] flex items-center justify-center gap-1')
    expect(tail).toContain('name="mdi:chevron-right"')
    expect(WXML).not.toContain('mt-[28rpx]')
    expect(PAGE).toContain('readerCountText: row.readerCountText')
    expect(PAGE).toContain('readerCountText: win.rows[win.current]?.readerCountText')
  })

  it('⭐ 词块底色只在切卡动画结束后揭示：reveal 绑当前 articleId，切走复位、切回复播', () => {
    expect(WXML).toContain('reveal="{{revealArticleId === item.articleId}}"')
    expect(PAGE).toContain("revealArticleId: ''")
    expect(PAGE).toContain('onSwiperAnimFinish(')
    expect(PAGE).toContain('this.setData({ revealArticleId: articleId })')
    expect(PAGE).toContain('stopVoiceAndWordAudio()')
  })

  it('切换卡片 / 重试会更新当前卡与点赞状态，空态保留原提示', () => {
    expect(PAGE).toContain('onSwiperChange')
    expect(PAGE).toContain('onPrevTap')
    expect(PAGE).toContain('onNextTap')
    expect(PAGE).toContain('syncCurrentLike(')
    expect(PAGE).toContain('if (!me.hasJoined()) return')
    expect(PAGE).toContain('setParticipationLike(')
    expect(WXML).toContain('{{copy.noParticipations}}')
    expect(WXML).toContain('{{copy.retry}}')
  })
})
