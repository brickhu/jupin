import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const PAGE = read('./leaderboard.ts')
const WXML = read('./leaderboard.wxml')
const NEWEST = read('./newest.ts')
const NEWEST_WXML = read('./newest.wxml')
const CARD = read('../../components/leaderboard-card/leaderboard-card.wxml')
const CARD_TS = read('../../components/leaderboard-card/leaderboard-card.ts')
const CARD_NO_COMMENT = CARD.replace(/<!--[\s\S]*?-->/g, '')
const STACK = read('./components/avatar-stack/avatar-stack.wxml')
const VOICE = read('../../components/user-voice/user-voice.ts')
const SHEET_TS = read('../../components/word-score-sheet/word-score-sheet.ts')
const BAR = read('../../components/score-bar/score-bar.wxml')
const PAGE_JSON = JSON.parse(read('./leaderboard.json')) as {
  usingComponents?: Record<string, string>
}
const APP = JSON.parse(read('../../app.json')) as { subpackages: { root: string; pages: string[] }[] }

/**
 * ⭐ 2026-12-18 排行榜改版的设计契约（静态守门）：
 *   横向 swiper 的参与卡 + 页面级点赞 + 我的参与状态 + 最新参与入口 / 最新参与页。
 * ⚠️ 这些「接线」在 tsc 里看不出（WXML 事件名写错、组件漏注册都是静默空白）。
 */
describe('排行榜首页（2026-12-18 改版）', () => {
  it('横向 swiper 按名次（sort=score）分页：首屏 20，滑近末尾自动续页', () => {
    expect(PAGE).toContain('PAGE_SIZE = 20')
    expect(PAGE).toContain("sort: 'score'")
    expect(PAGE).toContain('offset')
    expect(PAGE).toContain('onSwiperChange')
    expect(PAGE).toContain('loadMore()')
    expect(WXML).toContain('<swiper')
    expect(WXML).toContain('bindchange="onSwiperChange"')
    expect(WXML).toContain('bindanimationfinish="onSwiperAnimFinish"')
    expect(WXML).toContain('<leaderboard-card')
    expect(WXML).toContain('current + 1')
    expect(WXML).not.toContain('<scroll-view')
  })

  it('swiper 拉通全屏（可滑区域到左右边沿）；卡片仍居中、页边距放在 swiper-item 里', () => {
    expect(WXML).toContain('class="w-full mt-[30rpx] flex-1 min-h-0"')
    expect(WXML).toContain('<view class="h-full box-border px-5">')
    expect(WXML).not.toContain('mt-[30rpx] px-5')
    // 卡片本体仍是原来的宽度（由 item 内左右各 40rpx 的页边距决定）
    expect(WXML.match(/<swiper-item/g)?.length).toBe(1)
    expect(WXML.match(/<leaderboard-card/g)?.length).toBe(1)
  })

  it('整屏高度固定：swiper 吃剩余高度，swiper / swiper-item / 灰色卡片都用 h-full（不写死 985rpx）', () => {
    expect(WXML).toContain('h-screen overflow-hidden')
    expect(WXML).toContain('flex-1 min-h-0 w-full flex flex-col items-center')
    expect(WXML).toContain('<swiper class="h-full"')
    expect(WXML).not.toContain('h-[985rpx]')
    expect(CARD_NO_COMMENT).toContain('h-full min-h-0')
    expect(CARD_NO_COMMENT).not.toContain('h-[985rpx]')
    // 句子区按实测宽高自适应字号，整句放下、不再出现滚动条
    expect(CARD_NO_COMMENT).not.toContain('<scroll-view')
    expect(CARD_NO_COMMENT).toContain('id="lb-sentence"')
    expect(CARD_NO_COMMENT).toContain('fontRpx="{{fontRpx}}"')
    expect(CARD_NO_COMMENT).toContain('lineHeight="{{lineHeight}}"')
    expect(CARD_TS).toContain('fitSentenceFontRpx(')
    expect(CARD_TS).toContain('boundingClientRect(')
  })

  it('⭐ 首屏布局实测完成前整屏隐藏（底部按钮不先闪出），完成后 loading 与整屏同一次显示', () => {
    expect(WXML).toContain("style=\"visibility:{{layoutReady ? 'visible' : 'hidden'}}\"")
    expect(WXML).toContain('bind:layoutready="onCardLayoutReady"')
    expect(WXML).toContain('layoutKey="{{layoutKey}}"')
    expect(PAGE).toContain('layoutReady: false')
    expect(PAGE).toContain('awaitingLayout')
    expect(PAGE).toContain('onCardLayoutReady(')
    expect(PAGE).toContain('revealContent(')
    expect(PAGE).toContain('this.setData({ loading: false, layoutReady: true }, () => {')
    expect(PAGE).toContain('LAYOUT_FALLBACK_MS')
    expect(CARD_TS).toContain("triggerEvent('layoutready'")
    expect(CARD_TS).toContain('layoutKey: { type: Number, value: 0 }')
    expect(CARD_TS).toContain("'parts, dims, layoutKey'")
  })

  it('⭐ 词块底色只在切卡动画结束后揭示：reveal 绑当前卡，切走复位、切回复播', () => {
    expect(WXML).toContain('reveal="{{revealIndex === index}}"')
    expect(PAGE).toContain('revealIndex: -1')
    expect(PAGE).toContain('onSwiperAnimFinish(')
    expect(PAGE).toContain('this.setData({ revealIndex: current })')
    expect(PAGE).toContain('this.setData({ revealIndex: this.data.current })')
    expect(CARD_TS).toContain('reveal: { type: Boolean, value: true }')
    expect(CARD).toContain('reveal="{{reveal}}"')
  })

  it('⭐ 用户战绩卡底色是 page-2（排行榜与分享回流弹窗同组件共用）', () => {
    expect(CARD_NO_COMMENT).toContain('rounded-lg bg-page-2 px-[38rpx] py-4')
    expect(CARD_NO_COMMENT).not.toContain('rounded-lg bg-page-1')
  })

  it('参与卡组件嵌套现成组件：sentence（逐词上色）+ score-bar（compact 维度条）+ user-voice', () => {
    expect(CARD).toContain('<sentence')
    expect(CARD).toContain('<score-bar')
    expect(CARD).toContain('compact="{{true}}"')
    expect(CARD).toContain('<user-voice')
    expect(CARD).toContain('participationId="{{participationId}}"')
    /** 我的跟读等本人页面会传 submissionId（走本人通道）；公开榜单不传 */
    expect(CARD_NO_COMMENT).toContain('submissionId="{{submissionId}}"')
    expect(CARD_NO_COMMENT).toContain('recording-hidden="{{!showRecording}}"')
    expect(CARD_NO_COMMENT).toContain('can-listen="{{canListen}}"')
    expect(CARD_NO_COMMENT).toContain('autoplay="{{autoplay}}"')
    expect(CARD_NO_COMMENT).toContain('require-auth="{{requireAuth}}"')
    expect(CARD_TS).toContain('requireAuth: { type: Boolean, value: true }')
    expect(BAR).toContain('compact')
  })

  it('维度分值区域整体右侧留内边距 pr-1（8rpx）', () => {
    expect(CARD_NO_COMMENT).toContain('gap-[10rpx] pr-1')
  })

  it('灰色卡片内边距：上下统一 py-4（32rpx），不再用旧的 pt-5 / pb-[46rpx]', () => {
    expect(CARD_NO_COMMENT).toContain('px-[38rpx] py-4')
    expect(CARD_NO_COMMENT).not.toContain('pt-5')
    expect(CARD_NO_COMMENT).not.toContain('pb-[46rpx]')
  })

  it('点赞按钮容器 32×32px（64rpx）/ 心形图标 16×16px（32rpx）；分值区块与底部点赞行间距 gap-4（16px）', () => {
    expect(CARD_NO_COMMENT).toContain('w-2n h-2n')
    expect(CARD_NO_COMMENT).toContain('text-md')
    expect(CARD_NO_COMMENT).toContain('flex flex-col gap-4')
    expect(CARD_NO_COMMENT).not.toContain('flex flex-col gap-3')
    expect(CARD_NO_COMMENT).not.toContain('flex flex-col gap-2')
  })

  it('点赞后桃心换成实心 icon：未赞 heart-outline → 已赞 heart-fill', () => {
    expect(CARD_NO_COMMENT).toContain("liked ? 'local:heart-fill' : 'local:heart-outline'")
    expect(CARD_NO_COMMENT).toContain("liked ? 'text-error' : 'text-page-on'")
  })

  it('点听走公开的参与录音接口（不是只放行本人的 submission 音频）', () => {
    expect(VOICE).toContain('fetchParticipationAudio(participationId)')
    expect(VOICE).toContain("participationId: { type: String")
    expect(VOICE).toContain('fetchSubmissionAudio')
  })

  it('收听限制统一交给 user-voice：锁图标 / 原因 toast，不再叠透明层或各自弹 modal', () => {
    expect(CARD_NO_COMMENT).not.toContain('catchtap="onRecordingHidden"')
    expect(CARD_NO_COMMENT).not.toContain('catchtap="onListenDenied"')
    expect(CARD_NO_COMMENT).not.toContain('<user-voice wx:if')
    expect(CARD_TS).not.toContain("triggerEvent('recordinghidden')")
    expect(CARD_TS).not.toContain("triggerEvent('listendenied')")
    expect(WXML).not.toContain('canListen="{{participated}}"')
    expect(WXML).not.toContain('bind:listendenied')
    expect(WXML).not.toContain('bind:recordinghidden')
    expect(WXML).toContain('recording-hidden="{{wordScore.recordingHidden}}"')
    expect(WXML).toContain('require-auth="{{wordScore.requireAuth}}"')
    expect(PAGE).toContain('recordingHidden: row?.showRecording === false')
    expect(PAGE).toContain('recordingAccessOf({')
    expect(PAGE).toContain('showRecordingBlockedToast(access)')
    expect(PAGE).toContain('await ensureCanListen()')
    expect(PAGE).toContain('requireAuth: true')
    expect(PAGE).not.toContain('canListen: this.data.participated')
    expect(PAGE).not.toContain('onListenDenied')
    expect(PAGE).not.toContain('onRecordingHidden')
    expect(PAGE).not.toContain('wx.showModal')
  })

  it('⭐ 允许收听时自动加载并播放：滑屏一开始就换 current，旧卡停、新卡 loading → 播放', () => {
    expect(WXML).toContain('bindtransition="onSwiperTransition"')
    expect(WXML).toContain('autoplay="{{current === index}}"')
    expect(PAGE).toContain('onSwiperTransition(')
    expect(PAGE).toContain('applyCurrentCard(')
    expect(PAGE).toContain('this.setData({ current })')
  })

  it('⭐ 单击词块：播这个用户自己录音里该词的片段 + 同款提示条（带分值色和分数）', () => {
    expect(CARD_NO_COMMENT).toContain('bind:itemtap="onWordTap"')
    expect(CARD_TS).toContain("triggerEvent('wordtap'")
    expect(CARD_TS).toContain('participationId: this.data.participationId')
    expect(WXML).toContain('bind:wordtap="onWordPlay"')
    expect(WXML).toContain('<word-speak-toast')
    expect(PAGE_JSON.usingComponents?.['word-speak-toast']).toBe(
      '/components/word-speak-toast/word-speak-toast',
    )
    expect(PAGE).toContain('async onWordPlay(')
    expect(PAGE).toContain('playAudioUrl(src, COPY.messages.common.myPronunciation')
    expect(PAGE).toContain('startMs: detail.startMs')
    expect(PAGE).toContain('tone: point?.tone ?? \'\'')
    expect(PAGE).toContain('fetchParticipationAudio(participationId)')
    expect(PAGE).toContain('stopVoiceAndWordAudio()')
    expect(SHEET_TS).toContain('stopVoiceAndWordAudio()')
  })

  it('⭐ 长按词块仍弹统一的 word-score-sheet：带 index + participationId → 现取完整逐词明细', () => {
    expect(CARD_NO_COMMENT).toContain('bind:itemlongpress="onWordLongPress"')
    expect(CARD_NO_COMMENT).toContain('longpressable="{{true}}"')
    expect(CARD_TS).toContain("triggerEvent('wordlongpress'")
    expect(WXML).toContain('bind:wordlongpress="onWordLongPress"')
    expect(WXML).toContain('<word-score-sheet')
    expect(PAGE_JSON.usingComponents?.['word-score-sheet']).toBe('/components/word-score-sheet/word-score-sheet')
    expect(PAGE).toContain('async onWordLongPress(')
    expect(PAGE).toContain('wordScoreDetailsOf(')
    expect(PAGE).toContain('fetchParticipationDetail(participationId)')
    expect(PAGE).toContain('onWordScoreClose()')
  })

  it('词级面板的「听我这一遍」在排行榜走公开的参与录音；未参与 / 锁定统一 toast', () => {
    expect(SHEET_TS).toContain('fetchParticipationAudio(participationId)')
    expect(SHEET_TS).toContain('recordingAccessOf({')
    expect(SHEET_TS).toContain('showRecordingBlockedToast(access)')
    expect(SHEET_TS).not.toContain("this.triggerEvent('listendenied')")
    expect(SHEET_TS).not.toContain("this.triggerEvent('recordinghidden')")
    expect(SHEET_TS).toContain('canListen')
    expect(WXML).toContain('can-listen="{{wordScore.canListen}}"')
    expect(WXML).toContain('bind:close="onWordScoreClose"')
  })

  it('点赞是页面级动作：card 抛 like → 乐观更新 → 以服务端 likeCount 为准', () => {
    expect(CARD).toContain('catchtap="onLikeTap"')
    expect(CARD_TS).toContain("triggerEvent('like'")
    expect(WXML).toContain('bind:like="onLike"')
    expect(PAGE).toContain('setParticipationLike(')
    expect(PAGE).toContain('ensureAuthed()')
    expect(PAGE).toContain('likeCount')
    expect(PAGE).toContain('likeInFlight')
  })

  it('⭐ 未加入 / 访客不请求鉴权点赞态（只显示公开 likeCount）', () => {
    expect(PAGE).toContain('me.hasJoined()')
    expect(PAGE).toContain('? fetchMyParticipationLikes(articleId).catch(() => null)')
    expect(PAGE).toContain(': Promise.resolve(null)')
  })

  it('我的参与状态：已参与 → 最佳战绩页；未参与文案 + 主按钮回首页锁定这一句', () => {
    expect(PAGE).toContain('ROUTES.personalBest.url')
    expect(PAGE).toContain('backToHome(this.articleId)')
    expect(PAGE).toContain('myStandingOf(')
    expect(PAGE).toContain('participated')
    expect(WXML).toContain('onStatusTap')
    expect(WXML).toContain('onChallengeTap')
    expect(WXML).toContain('{{myText}}')
    expect(WXML).toContain('{{ctaText}}')
  })

  it('底部最新参与入口：avatar-stack + 文案 → pages/leaderboard/newest（带 articleId）', () => {
    expect(WXML).toContain('<avatar-stack')
    expect(WXML).toContain('最新参与')
    expect(WXML).toContain('onOpenNewest')
    expect(PAGE).toContain('ROUTES.leaderboardNewest.url')
    expect(STACK).toContain('-ml-[12rpx]')
    expect(APP.subpackages.find((p) => p.root === 'pages/leaderboard')?.pages).toContain('newest')
  })
})

describe('最新参与页（2026-12-18）', () => {
  it('本句参与者按 sort=time（lastAt 倒序），分页与滚到底续页', () => {
    expect(NEWEST).toContain("sort: 'time'")
    expect(NEWEST).toContain('fetchArticleParticipations')
    expect(NEWEST).toContain('onReachBottom')
    expect(NEWEST).toContain('loadMore()')
    expect(NEWEST_WXML).toContain('{{item.text}}')
    expect(NEWEST_WXML).toContain('{{item.timeText}}')
  })
})
