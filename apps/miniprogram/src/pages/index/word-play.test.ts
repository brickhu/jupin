import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf-8')
const PAGE = read('./index.ts')
const PAGE_WXML = read('./index.wxml')

const start = PAGE.indexOf('async onWordPlay(')
const PLAY = PAGE.slice(start, PAGE.indexOf('cancelWordSpeak()', start))

/**
 * 首页浏览态短按单词 = 直接听发音，不弹词卡。
 * 组件那边（wordplay 事件）由 `components/player/word-tap.test.ts` 真跑组件守住；
 * 这里守页面的接线、原声让路与取消口径。
 */
describe('首页浏览态短按单词听发音', () => {
  it('⭐ player 的 wordplay 接到 onWordPlay；长按 / confirm 的 wordtap 仍是原来的 onWordTap', () => {
    expect(PAGE_WXML).toContain('bind:wordplay="onWordPlay"')
    expect(PAGE_WXML).toContain('bind:wordtap="onWordTap"')
    expect(start).toBeGreaterThan(-1)
    expect(PAGE).toContain('playWordPronunciation(word, { isLive })')
  })

  it('只接浏览态，且把这一按的代次作废判据交给异步查词链路', () => {
    expect(PLAY).toContain("if (this.data.playerState !== 'browsing') return")
    expect(PLAY).toContain('const seq = ++s.wordSpeakSeq')
    expect(PLAY).toContain('const isLive = () => seq === s.wordSpeakSeq')
    expect(PLAY).toContain('ok = await playWordPronunciation(word, { isLive })')
    expect(PLAY).toContain('} catch {\n      ok = false\n    }')
    expect(PLAY).toContain('if (!isLive()) return')
  })

  it('⭐ 先让原声让路：在播 / 缓冲暂停（保留位置），加载中取消加载；不自动续播', () => {
    expect(PLAY).toContain("if (ps.status === 'playing' || ps.status === 'buffering') player?.pause?.()")
    expect(PLAY).toContain("else if (ps.status === 'loading') player?.stop?.()")
    expect(PLAY).toContain('stopAudio()')
    expect(PLAY).not.toContain('resumeByUser')
    expect(PLAY).not.toContain('.play(')
  })

  it('播不出来给一句人话提示（没有别的界面反馈）', () => {
    expect(PLAY).toContain("if (!ok) wx.showToast({ title: '这个单词没播出来，再试一次', icon: 'none' })")
  })

  it('取消：代次 +1 并停掉旁路声音；切屏 / 离页 / 离开浏览态 / 弹词卡都会调用', () => {
    expect(PAGE).toContain('this.data.scratch.wordSpeakSeq += 1')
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
  })
})
