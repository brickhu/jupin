import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const TS = read('./shared-invite.ts')
const WXML = read('./shared-invite.wxml')
const JSON_CFG = JSON.parse(read('./shared-invite.json')) as { usingComponents: Record<string, string> }
const PAGE = read('../../pages/index/index.ts')
const PAGE_WXML = read('../../pages/index/index.wxml')
const PLAYER = read('../../components/player/player.ts')

function methodBody(name: string, nextMarker: string): string {
  const at = PAGE.indexOf(name + '(')
  if (at < 0) return ''
  const end = PAGE.indexOf(nextMarker, at)
  return PAGE.slice(at, end < 0 ? at + 1200 : end)
}

/**
 * ⭐ 听读挑战邀请（2026-12-20 改版；设计稿 1339:2588 / 1557:6173）：
 *   半屏外壳 + 排行榜同款战绩卡 + 底部参与两态 + 关闭 / 参与挑战的列表语义。
 */
describe('shared-invite — 听读挑战邀请半屏', () => {
  it('外层用 half-screen-dialog 的 fit-content grabber 抽屉（最高 85vh，仅下拉关闭；无标题栏和关闭按钮），不再用 ui-dialog', () => {
    expect(WXML).toContain('<view slot="content" class="px-5 -mb-6">')
    expect(WXML).not.toContain('margin-bottom:-24px')
    expect(WXML).not.toContain('pt-2')
    expect(JSON_CFG.usingComponents['half-screen-dialog']).toBe('/components/half-screen-dialog/half-screen-dialog')
    expect(JSON_CFG.usingComponents['ui-dialog']).toBeUndefined()
    expect(WXML).toContain('<half-screen-dialog')
    expect(WXML).toContain('mode="fit-content"')
    expect(WXML).not.toContain('height="85vh"')
    expect(WXML).toContain('grabber="{{true}}"')
    expect(WXML).not.toContain('slot="titlebar"')
    expect(WXML).not.toContain('onTitleClose')
    expect(WXML).not.toContain('aria-label="关闭"')
    expect(WXML).toContain('slot="footer"')
    expect(WXML).not.toContain('<ui-dialog')
    expect(TS).not.toContain('onTitleClose')
    // 半屏自己登记 overlayPause；组件不能再自己算一遍
    expect(TS).not.toContain('overlayPause')
  })

  it('主体复用排行榜同一张 leaderboard-card（同形 card 视图逐字段传入）', () => {
    expect(JSON_CFG.usingComponents['leaderboard-card']).toBe('/components/leaderboard-card/leaderboard-card')
    expect(WXML).toContain('<leaderboard-card')
    for (const field of ['rank', 'userId', 'nickname', 'avatar', 'scoreInt', 'scoreDec', 'dims', 'parts', 'variants', 'durationMs', 'participationId', 'timeText', 'likeCount', 'liked']) {
      expect(WXML).toContain(field + '="{{card.' + field + '}}"')
    }
    expect(WXML).toContain('canListen="{{canListen}}"')
    expect(WXML).toContain('requireAuth="{{!audioSrc}}"')
    expect(TS).toContain('LeaderboardCardView')
    expect(PAGE).toContain('leaderboardCardOf(')
    expect(PAGE).toContain('leaderboardSentenceOf(')
    expect(PAGE).toContain('reachedAt: rec.reachedAt')
    expect(PAGE).toContain('likeCount: rec.likeCount')
  })

  it('底部两态文案与设计稿一致：参与过 / 还没有参与过，主按钮随之变', () => {
    expect(PAGE).toContain('COPY.messages.pages.index.openSharedInvite')
    expect(PAGE).toContain('COPY.messages.pages.index.openSharedInvite3')
    expect(PAGE).toContain('COPY.messages.pages.index.openSharedInvite2')
    expect(PAGE).toContain('myStandingOf(')
    expect(WXML).toContain('{{myText}}')
    expect(WXML).toContain('{{ctaText}}')
    expect(WXML).toContain('wx:if="{{participated}}"')
  })

  it('关闭：收半屏 + 停声（show=false 同时关掉自动播放）；默认推荐列表仍照常加载（autoplay=false）', () => {
    const close = methodBody('onSharedInviteClose', 'onSharedInviteJoin')
    expect(close).toContain("this.setData({ 'sharedInvite.visible': false })")
    expect(close).toContain('cancelWordSpeak()')
    expect(close).not.toContain('play')
    expect(PAGE).not.toContain('onSharedInviteCancel')
    expect(PAGE).not.toContain('onSharedInvitePlayVoice')
    expect(PAGE).not.toContain('playSharedInviteVoice')
    expect(PAGE).toContain("autoplay: launch.participationId ? 'false' : 'true'")
    expect(WXML).toContain('autoplay="{{show}}"')
  })

  it('关闭后默认列表要能「显示但不播放」：autoPlay=false 的屏不等音频就揭开', () => {
    expect(PLAYER).toContain('const waitAudio = !!info.audio?.src && !playingNow && info.autoPlay !== false')
    expect(PLAYER).toContain('autoPlay === false')
    expect(PAGE).not.toContain('player.play(0)')
  })

  it('面板 fit-content 最高 85vh；卡片按 grabber 后的剩余空间收缩（rpx 部分跟屏宽换算而不是写死 px）', () => {
    expect(WXML).toContain('height:calc(85vh - 124rpx - 124px)')
    expect(WXML).toContain('height:calc(85vh - 124rpx - 90px - env(safe-area-inset-bottom))')
    // 不再用设计稿 985rpx 封顶：剩余视口多少，卡片就多高（小屏由卡片内部 scroll-view 滚）
    expect(WXML).not.toContain('max-height:985rpx')
  })

  it('词级面板排在 shared-invite 之后：同 z 层打开时要盖住邀请半屏', () => {
    expect(PAGE_WXML.indexOf('<word-score-sheet')).toBeGreaterThan(PAGE_WXML.indexOf('<shared-invite'))
  })

  it('参与挑战：隐藏半屏 → locate(articleId)（新 seed + resetFeed 刷新列表并锁定目标金句）', () => {
    const join = methodBody('onSharedInviteJoin', 'onSharedInviteStatusTap')
    expect(join).toContain("this.setData({ 'sharedInvite.visible': false })")
    expect(join).toContain('cancelWordSpeak()')
    expect(join).toContain('controller?.locate(articleId)')
    expect(PAGE_WXML).toContain('bind:join="onSharedInviteJoin"')
    expect(PAGE_WXML).toContain('bind:close="onSharedInviteClose"')
  })

  it('卡片事件回主页：点赞 / 用户主页 / 词级面板 / 播放失败都接到页面方法；收听限制由 user-voice 统一 toast', () => {
    for (const ev of ['like', 'user', 'wordtap', 'voiceerror']) {
      expect(WXML).toContain('bind:' + ev + '="onCard')
      expect(PAGE_WXML).toContain('bind:' + ev + '="onSharedInvite')
    }
    expect(WXML).not.toContain('bind:listendenied')
    expect(PAGE).not.toContain('onSharedInviteListenDenied')
    expect(PAGE).toContain('wordScoreDetailsOf(')
    expect(PAGE).toContain('fetchMyParticipationLikes(')
    expect(PAGE).toContain('refreshParticipation(')
  })

  it('页面接新 props（card / 两态文案 / canListen），不再传旧的 tokens / dims / hasVoice', () => {
    expect(PAGE_WXML).toContain('card="{{sharedInvite.card}}"')
    expect(PAGE_WXML).toContain('participated="{{sharedInvite.participated}}"')
    expect(PAGE_WXML).toContain('my-text="{{sharedInvite.myText}}"')
    expect(PAGE_WXML).toContain('cta-text="{{sharedInvite.ctaText}}"')
    expect(PAGE_WXML).toContain('can-listen="{{sharedInvite.canListen}}"')
    expect(PAGE_WXML).toContain('audio-src="{{sharedInvite.audioSrc}}"')
    expect(PAGE_WXML).not.toContain('show-recording="{{sharedInvite.card.showRecording}}"')
    expect(PAGE_WXML).not.toContain('has-voice="{{sharedInvite.hasVoice}}"')
    expect(PAGE_WXML).not.toContain('tokens="{{sharedInvite.tokens}}"')
  })

  it('带语音分享回流直接播放分享详情下发的音频地址，不套用榜单展示开关', () => {
    expect(PAGE).toContain("audioSrc: audio && rec.audio ? rec.audio.url : ''")
    expect(PAGE).toContain('canListen: participated || (audio && !!rec.audio)')
    expect(PAGE).toContain('requireAuth: !this.data.sharedInvite.audioSrc')
    expect(WXML).toContain('audioSrc="{{audioSrc}}"')
    expect(WXML).not.toContain('preferAudioSrc')
    expect(WXML).toContain('showRecording="{{audioSrc ? true : card.showRecording}}"')
    expect(PAGE).toContain('audioSrc: this.data.sharedInvite.audioSrc')
    expect(PAGE_WXML).toContain('audio-src="{{wordScore.audioSrc}}"')
  })
})
