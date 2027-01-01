import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf-8')
const PAGE = read('./index.ts')
const PAGE_WXML = read('./index.wxml')
const PAGE_JSON = JSON.parse(read('./index.json')) as { usingComponents: Record<string, string> }
const TOAST_WXML = read('../../components/word-speak-toast/word-speak-toast.wxml')

const start = PAGE.indexOf('async onWordPlay(')
const PLAY = PAGE.slice(start, PAGE.indexOf('cancelWordSpeak()', start))

/**
 * 首页浏览态短按单词 = 直接听发音，不弹词卡。
 * 组件那边（wordplay 事件）由 `components/player/word-tap.test.ts` 真跑组件守住；
 * 这里守页面的接线、原声让路与取消口径。
 */
describe('首页浏览态短按单词听发音', () => {
  it('⭐ player 的 wordplay / wordscoreplay 接到页面；长按的 wordtap 仍走 onWordTap', () => {
    expect(PAGE_WXML).toContain('bind:wordplay="onWordPlay"')
    expect(PAGE_WXML).toContain('bind:wordscoreplay="onWordScorePlay"')
    expect(PAGE_WXML).toContain('bind:wordtap="onWordTap"')
    expect(start).toBeGreaterThan(-1)
    expect(PLAY).toContain('playWordPronunciation(word, {')
    expect(PLAY).toContain('isLive,')
  })

  it('只接浏览态，且把这一按的代次作废判据交给异步查词链路', () => {
    expect(PLAY).toContain("if (this.data.playerState !== 'browsing') return")
    expect(PLAY).toContain('const token = ++ws.token')
    expect(PLAY).toContain('const isLive = () => ws.token === token')
    expect(PLAY).toContain('ok = await playWordPronunciation(word, {')
    expect(PLAY).toContain('if (!isLive() || ws.word !== word) return')
  })

  it('⭐ 同词加载中重复短按直接忽略：guard 在收起 loading / 停声 / 开新一代之前', () => {
    const guardAt = PLAY.indexOf('if (ws.word === word) return')
    expect(guardAt).toBeGreaterThan(-1)
    expect(guardAt).toBeLessThan(PLAY.indexOf('this.hideWordSpeakToast()'))
    expect(guardAt).toBeLessThan(PLAY.indexOf('stopVoiceAndWordAudio()'))
    expect(guardAt).toBeLessThan(PLAY.indexOf('++ws.token'))
  })

  it('⭐ 浏览态点词只走词典发音：不读句子原生逐词时间锚点', () => {
    expect(PAGE).not.toContain('WORD_PLAY_TAIL_MS')
    expect(PLAY).not.toContain('playAudioUrl')
    expect(PLAY).not.toContain('startMs')
    expect(PLAY).not.toContain('endMs')
    expect(PLAY).toContain('playWordPronunciation(word, {')
    const controller = read('./player-controller.ts')
    expect(controller).not.toContain('wordStartMs')
    expect(controller).not.toContain('wordEndMs')
    const player = read('../../components/player/player.ts')
    expect(player).not.toContain('wordStartMs')
    expect(player).not.toContain('wordEndMs')
    const info = read('../../components/player/play-item-info.ts')
    expect(info).not.toContain('wordStartMs')
    expect(info).not.toContain('wordEndMs')
    const helper = read('../../lib/audio/word-pronounce.ts')
    expect(helper).toContain('lookupWord(clean)')
    expect(helper).toContain('dictAudioSrcOfEntry(clean, 1, entry)')
  })

  it('⭐ 提示条：短按立即显示 loading（标题=单词）→ 出声后只换声波图标（不消失）→ 播完才收', () => {
    expect(PLAY).toContain(
      "this.setData({ wordSpeakToast: { visible: true, word, playing: false, score: '', tone: '' } })",
    )
    expect(PLAY).toContain("this.setData({ 'wordSpeakToast.playing': true })")
    expect(PLAY).toContain('onEnded: () => this.finishWordSpeak(token)')
    expect(PLAY).toContain('this.finishWordSpeak(token)')
    expect(PLAY).toContain('WORD_SPEAK_MAX_MS')
    /** 系统 loading 的图标换不了 ⇒ 改用页面自绘提示条 */
    expect(PAGE).not.toContain('wx.showLoading')
    expect(PAGE).not.toContain('wx.hideLoading')
  })

  it('提示条组件：loading 与声波图标二选一，标题 = word；首页接 props', () => {
    expect(PAGE_WXML).toContain('<word-speak-toast')
    expect(PAGE_WXML).toContain('show="{{wordSpeakToast.visible}}"')
    expect(PAGE_WXML).toContain('word="{{wordSpeakToast.word}}"')
    expect(PAGE_WXML).toContain('playing="{{wordSpeakToast.playing}}"')
    expect(PAGE_JSON.usingComponents['word-speak-toast']).toBe(
      '/components/word-speak-toast/word-speak-toast',
    )
    expect(TOAST_WXML).toContain('wx:if="{{show}}"')
    expect(TOAST_WXML).toContain('name="local:sound"')
    expect(TOAST_WXML).toContain('name="mdi:loading"')
    expect(TOAST_WXML).toContain('spinner-image')
    expect(TOAST_WXML).toContain('wx:if="{{playing}}"')
    expect(TOAST_WXML).toContain('{{word}}')
    /** 可选分数：底色用该词分数所在 0–90 刻度的 score 色（90%）；文字（单词 + 分数）统一 page-1，直接跟在词后面 */
    expect(TOAST_WXML).toContain("tone === 'score-0' ? 'bg-score-0/90'")
    expect(TOAST_WXML).toContain("tone === 'score-90' ? 'bg-score-90/90'")
    expect(TOAST_WXML).not.toContain('bg-score-bad/90')
    expect(TOAST_WXML).not.toContain('bg-score-high/90')
    expect(TOAST_WXML).toContain("'bg-page-on/80'")
    expect(TOAST_WXML).not.toContain('{{scoreClass}}')
    expect(TOAST_WXML).toContain('wx:if="{{score}}"')
    expect(TOAST_WXML).toContain('text-page-1">{{score}}')
    /** 默认（首页 / 缺分数）提示条配色：背景 page-on 80%，前景（文字 + 图标）page-1 */
    expect(TOAST_WXML).toContain('text-page-1 {{tone')
    expect(TOAST_WXML).not.toContain('bg-[rgba(19,19,17,0.86)] text-primary-on')
  })

  it('finishWordSpeak 只认当前 token：播完收提示并释放 word；不当前就什么都不做', () => {
    const finish = PAGE.slice(
      PAGE.indexOf('  finishWordSpeak(token: number) {'),
      PAGE.indexOf('  /** 收起提示条并清掉兜底计时器'),
    )
    expect(finish).toContain('if (ws.token !== token) return')
    expect(finish).toContain("ws.word = ''")
    expect(finish).toContain('this.hideWordSpeakToast()')
    const hideToast = PAGE.slice(
      PAGE.indexOf('  hideWordSpeakToast() {'),
      PAGE.indexOf('  /** 作废在途的短按发音'),
    )
    expect(hideToast).toContain('clearTimeout(ws.endTimer)')
    expect(hideToast).toContain(
      "wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' }",
    )
  })

  it('⭐ 先让原声让路：在播 / 缓冲暂停（保留位置），加载中取消加载；不自动续播', () => {
    expect(PLAY).toContain("if (ps.status === 'playing' || ps.status === 'buffering') player?.pause?.()")
    expect(PLAY).toContain("else if (ps.status === 'loading') player?.stop?.()")
    expect(PLAY).toContain('stopVoiceAndWordAudio()')
    expect(PLAY).toContain('beforePlay: pauseStandardForWord')
    expect(PLAY).not.toContain('resumeByUser')
    expect(PLAY).not.toContain('.play(')
  })

  it('播不出来给一句人话提示（没有别的界面反馈）', () => {
    expect(PLAY).toContain('if (!ok) {')
    expect(PLAY).toContain('this.finishWordSpeak(token)')
    expect(PLAY).toContain('wx.showToast({ title: COPY.messages.pages.index.onWordPlayTitle, icon: \'none\' })')
  })

  it('取消：代次 +1 并停掉旁路声音；切屏 / 离页 / 离开浏览态 / 弹词卡都会调用', () => {
    const cancel = PAGE.slice(
      PAGE.indexOf('  cancelWordSpeak() {'),
      PAGE.indexOf('  /** 导航条恢复 100%'),
    )
    expect(cancel).toContain('ws.token += 1')
    expect(cancel).toContain("ws.word = ''")
    expect(cancel).toContain('this.hideWordSpeakToast()')
    expect(cancel).toContain('stopVoiceAndWordAudio()')
    const sweep = PAGE.slice(PAGE.indexOf('onSweeped('), PAGE.indexOf('onAudioPlaying('))
    expect(sweep).toContain('this.cancelWordSpeak()')
    const hide = PAGE.slice(PAGE.indexOf('onHide()'), PAGE.indexOf('onUnload()'))
    expect(hide).toContain('this.cancelWordSpeak()')
    const unload = PAGE.slice(PAGE.indexOf('onUnload()'), PAGE.indexOf('onOpenUserSheet()'))
    expect(unload).toContain('this.cancelWordSpeak()')
    const stateChange = PAGE.slice(
      PAGE.indexOf('  onStateChange('),
      PAGE.indexOf('  /** ⭐ 打开「最佳战绩」二级页'),
    )
    expect(stateChange).toContain("if (d.kind === 'state' && String(d.state || '') !== 'browsing') this.cancelWordSpeak()")
    const wordTap = PAGE.slice(PAGE.indexOf('onWordTap('), PAGE.indexOf('async onWordPlay('))
    expect(wordTap).toContain('this.cancelWordSpeak()')
    /** 打开其它浮层 / 跳走时也要作废，别让查词晚到后在浮层里出声 */
    for (const handler of ['onOpenUserSheet()', 'onOpenCategory()', 'onOpenQuoteShare()', 'onOpenSearch()']) {
      const at = PAGE.indexOf('  ' + handler + ' {')
      expect(at).toBeGreaterThan(-1)
      const end = PAGE.indexOf('\n  },', at)
      expect(end).toBeGreaterThan(at)
      expect(PAGE.slice(at, end)).toContain('this.cancelWordSpeak()')
    }
  })
})

describe('战绩确认页单击词块：播这一把的词音 + 带分数的同款提示条', () => {
  const START = PAGE.indexOf('async onWordScorePlay(')
  const CONFIRM_PLAY = PAGE.slice(START, PAGE.indexOf('  /** 这一轮发音正常播完', START))

  it('⭐ confirm 短按走 wordscoreplay → onWordScorePlay；长按仍是 wordtap 开词级面板', () => {
    expect(PAGE_WXML).toContain('bind:wordscoreplay="onWordScorePlay"')
    expect(START).toBeGreaterThan(-1)
    expect(CONFIRM_PLAY).toContain("if (this.data.playerState !== 'confirm') return")
    /** 长按那条 wordtap 仍在，页面 onWordTap 的 confirm 分支照旧开 word-score-sheet */
    expect(PAGE).toContain('this.setData({ wordSpeakToast:')
    expect(PAGE).toContain('wordScore: {')
  })

  it('⭐ 用这一把的词级明细（分数/区间）与这一把的录音（同「听我这一遍」）', () => {
    expect(CONFIRM_PLAY).toContain('controller.wordAt(wi)')
    expect(CONFIRM_PLAY).toContain('controller.checkSubmissionId()')
    expect(CONFIRM_PLAY).toContain('fetchSubmissionAudio(submissionId)')
    expect(CONFIRM_PLAY).toContain('playAudioUrl(src, COPY.messages.common.myPronunciation')
    expect(CONFIRM_PLAY).toContain('startMs: detail.startMs')
    expect(CONFIRM_PLAY).toContain('endMs: detail.endMs')
    expect(CONFIRM_PLAY).toContain('stopVoiceAndWordAudio()')
    expect(CONFIRM_PLAY).toContain('wordToneOf(detail.score)?.variant')
    expect(CONFIRM_PLAY).toContain("score: hasScore ? String(Math.round(detail.score)) : '—'")
  })

  it('⭐ 同词加载 / 播放中重复点忽略；提示条与首页共用（score / tone 传入）', () => {
    expect(CONFIRM_PLAY).toContain('if (ws.word === key) return')
    expect(CONFIRM_PLAY).toContain('this.cancelWordSpeak()')
    expect(CONFIRM_PLAY).toContain('() => this.finishWordSpeak(token)')
    expect(CONFIRM_PLAY).toContain('WORD_SPEAK_MAX_MS')
    expect(PAGE_WXML).toContain('score="{{wordSpeakToast.score}}"')
    expect(PAGE_WXML).toContain('tone="{{wordSpeakToast.tone}}"')
  })
})
