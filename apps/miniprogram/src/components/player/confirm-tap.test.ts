import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const PLAYER_WXML = read('./player.wxml')
const PLAYER_TS = read('./player.ts')
const VOICE_WXML = read('../user-voice/user-voice.wxml')

/**
 * ⭐ 确认页点词曾经被「点屏幕播用户录音」的透明拦截层劫持：
 *   · 拦截层 z-91，盖在正文（z-1）上，点词到不了 sentence-item；
 *   · 它的 bindtap 还会调 user-voice.onTap，把点击当成"重听这一遍"。
 * 现在：点屏幕不播音；拦截层只在不需要点词的录音态里挡手势；用户录音只由左上角按钮播。
 */
describe('confirm 点词不被用户录音事件劫持', () => {
  it('⭐ 删掉「点屏幕播用户录音」的 onBlankTap（WXML 绑定 + 方法都没了）', () => {
    expect(PLAYER_WXML).not.toContain('onBlankTap')
    expect(PLAYER_TS).not.toContain('onBlankTap')
    expect(PLAYER_WXML).not.toContain('bindtap="onBlankTap"')
  })

  it('⭐ confirm 不盖透明拦截层：词块点击才能到达 sentence-item', () => {
    expect(PLAYER_WXML).toContain(
      `wx:if="{{phase === 'recording' || phase === 'recorded' || phase === 'checking'}}"`,
    )
    expect(PLAYER_WXML).not.toContain(`wx:if="{{phase !== 'idle'}}"`)
    // 等数据时的 swipeLocked 拦截层是另一条，仍保留
    expect(PLAYER_WXML).toContain('wx:if="{{swiperLocked && !sentenceError}}"')
  })

  it('⭐ 用户录音只由左上角 user-voice 按钮播：图标 + 时长在同一个 catchtap 区域里', () => {
    expect(VOICE_WXML).toMatch(/<view[^>]*catchtap="onTap"/)
    expect(VOICE_WXML).toContain('local:user-voice')
    expect(VOICE_WXML).toContain('{{durationText}}')
    // 确认态顶部就是这颗按钮，且它是用户录音的唯一播放入口
    expect(PLAYER_WXML).toContain('wx:elif="{{phase === \'confirm\'}}" id="voice"')
  })

  it('⭐ 词块点击链仍通：itemtap → wordtap（confirm 分支）', () => {
    expect(PLAYER_WXML).toContain('bind:itemtap="onWordTap"')
    expect(PLAYER_TS).toContain("triggerEvent('wordtap'")
    expect(PLAYER_TS).toContain("if (this.data.phase !== 'confirm')")
  })
})
