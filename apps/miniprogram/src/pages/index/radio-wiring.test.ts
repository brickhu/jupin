import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * B306 首页背景乐电台的**接线守卫**：
 * 状态机本体在 lib/audio/radio.test.ts（行为测试），这里只钉住首页有没有把它接上。
 */
const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const PAGE_WXML = readFileSync(DIR + 'index.wxml', 'utf-8')
const PLAYER = readFileSync(DIR + '../../components/player/player.ts', 'utf-8')
const PLAYER_WXML = readFileSync(DIR + '../../components/player/player.wxml', 'utf-8')

describe('首页背景乐电台 · 接线', () => {
  it('页面生命周期：onShow 进 feed、onHide / onUnload 离 feed', () => {
    expect(PAGE).toContain('radioEnterFeed()')
    expect(PAGE).toContain('radioLeaveFeed()')
    const onShow = PAGE.slice(PAGE.indexOf('  onShow() {'), PAGE.indexOf('  onHide() {'))
    expect(onShow).toContain('radioEnterFeed()')
    const onHide = PAGE.slice(PAGE.indexOf('  onHide() {'), PAGE.indexOf('  onUnload() {'))
    expect(onHide).toContain('radioLeaveFeed()')
    const onUnload = PAGE.slice(PAGE.indexOf('  onUnload() {'), PAGE.indexOf('  /**\n   * ⭐ 页面级抽屉'))
    expect(onUnload).toContain('radioLeaveFeed()')
  })

  it('⭐ 只有 loading / browsing 算「刷句子」：录音 / 已录 / 检测 / confirm 要把电台停掉', () => {
    expect(PAGE).toContain("patch.playerState === 'browsing' || patch.playerState === 'loading'")
    expect(PAGE).toContain('!this.data.scratch.confirmFlow &&')
    /** confirm 后的 flashies 庆祝闪屏：state 已是 browsing、但 confirmFlow 未结束 → 电台仍停 */
    expect(PAGE).toContain('radioSetBrowsing(!v && (state === \'browsing\' || state === \'loading\'))')
  })

  it('开关：页面 onRadioToggle 只翻电台自己的开关并回写 radioOn（不碰原声）', () => {
    expect(PAGE).toContain('onRadioToggle()')
    const start = PAGE.indexOf('  onRadioToggle()')
    const block = PAGE.slice(start, start + 400)
    expect(block).toContain('radioToggle()')
    expect(block).toContain('this.setData({ radioOn: on })')
    expect(block).not.toContain('stopAudio')
    expect(block).not.toContain('pause(')
    expect(block).not.toContain('stopPlayer')
  })

  it('原声开始 / 暂停 / 停止时立即同步让位音量（不等轮询）', () => {
    expect(PAGE.split('radioSyncVolume()').length - 1).toBe(3)
  })

  it('模板把 radioOn 喂给 player，并监听 radiotoggle', () => {
    expect(PAGE_WXML).toContain('radio-on="{{radioOn}}"')
    expect(PAGE_WXML).toContain('bind:radiotoggle="onRadioToggle"')
    expect(PAGE).toMatch(/data: \{[\s\S]*?radioOn: true/)
    expect(PAGE).toContain('radioOn: radioIsOn()')
  })

  it('player 只报告开关意图：新属性 radioOn + 新事件 radiotoggle；提示行右侧有胶囊', () => {
    expect(PLAYER).toMatch(/radioOn: \{ type: Boolean, value: true \}/)
    expect(PLAYER).toContain("this.triggerEvent('radiotoggle')")
    expect(PLAYER_WXML).toContain('♪ 背景乐')
    expect(PLAYER_WXML).toContain('radioOn')
    expect(PLAYER_WXML).toContain('catchtap="onRadioToggle"')
    expect(PLAYER_WXML).toContain('背景乐 {{radioOn ? \'开\' : \'关\'}}')
  })
})
