import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { wordVariantOf } from '../lib/word-colors'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')

const ITEM_WXML = read('sentence-item/sentence-item.wxml')
const ITEM_TS = read('sentence-item/sentence-item.ts')
const SENTENCE_WXML = read('sentence/sentence.wxml')
const SENTENCE_TS = read('sentence/sentence.ts')
const PLAYER_WXML = read('player/player.wxml')
const PLAYER_TS = read('player/player.ts')
const BEST_WXML = read('../pages/personal-best/index.wxml')

/**
 * ⭐ 句子组件（sentence / sentence-item）—— 两处共用，守门三件事：
 *    · atom 支持 text/punct/link + plain/normal/underline/red/yellow/green
 *    · 两层都是 virtualHost（否则宿主节点会把 flex 排版/基线撑歪）
 *    · player 与最佳战绩走同一份 variant 映射，不再各自写红黄绿
 */
describe('sentence-item', () => {
  it('⭐ 支持 text / punct / link 三种 type', () => {
    for (const t of ["type === 'link'", "type === 'punct'"]) expect(ITEM_WXML).toContain(t)
    expect(ITEM_WXML).toContain('{{text}}')
  })

  it('⭐ 支持 plain / normal / underline / red / yellow / green', () => {
    expect(ITEM_WXML).toContain("variant === 'normal'")
    expect(ITEM_WXML).toContain('border-b-current')
    expect(ITEM_WXML).toContain("variant === 'underline'")
    expect(ITEM_WXML).toContain("variant === 'red'")
    expect(ITEM_WXML).toContain("variant === 'yellow'")
    expect(ITEM_WXML).toContain("variant === 'green'")
    expect(ITEM_WXML).toContain('border-b-score-bad')
    expect(ITEM_WXML).toContain('border-b-score-low')
    expect(ITEM_WXML).toContain('border-b-score-high')
    expect(ITEM_WXML).toContain('border-b-dotted')
    expect(ITEM_WXML).not.toContain('text-score-')
  })

  it('⭐ 点击/长按是两个独立开关，detail 都带 index + text', () => {
    expect(ITEM_TS).toContain('tappable')
    expect(ITEM_TS).toContain('longpressable')
    expect(ITEM_TS).toContain("triggerEvent('tap', { index: this.data.index, text: this.data.text })")
    expect(ITEM_TS).toContain("triggerEvent('longpress', { index: this.data.index, text: this.data.text })")
    expect(SENTENCE_TS).toContain('tappable')
    expect(SENTENCE_TS).toContain('longpressable')
    // 关闭点击不能顺手把长按也关了（pointer-events-none 会）
    expect(ITEM_WXML).not.toContain('pointer-events-none')
  })

  it('⭐ 词块颜色变化要有过渡（黑→红/黄/绿不瞬切）', () => {
    expect(ITEM_WXML).toContain('transition-[opacity,transform,color')
  })

  it('⭐ pop 的 scale 放在词块 view 上（Skyline 下 text transform 不可靠）', () => {
    expect(SENTENCE_WXML).toContain("index === popWord ? 'scale-105' : 'scale-100'")
    expect(ITEM_WXML).not.toContain('scale-105')
  })

  it('⭐ 句子统一 JupinSerif（不再有 font 开关）', () => {
    expect(ITEM_WXML).toContain('font-jupin')
    expect(SENTENCE_TS).not.toContain('font: {')
  })

  it('⭐ link 常驻，只切 opacity（录音态出现时不重建 DOM）', () => {
    expect(SENTENCE_WXML).toContain('type="link" show=')
    expect(SENTENCE_WXML).not.toContain('wx:if="{{links[index]}}"')
    expect(ITEM_WXML).toContain('show ?')
    expect(ITEM_WXML).toContain('transition-[opacity,transform]')
  })

  it('⭐ 纯工具类 + virtualHost', () => {
    expect(ITEM_TS).toContain('virtualHost: true')
    expect(existsSync(DIR + 'sentence-item/sentence-item.wxss')).toBe(false)
  })
})

describe('sentence', () => {
  it('⭐ 组合 sentence-item，并保留 tap / longpress 冒泡', () => {
    expect(SENTENCE_WXML).toContain('<sentence-item')
    expect(SENTENCE_WXML).toContain('bind:tap="onItemTap"')
    expect(SENTENCE_WXML).toContain('bind:longpress="onItemLong"')
    expect(SENTENCE_TS).toContain("triggerEvent('itemtap'")
    expect(SENTENCE_TS).toContain("triggerEvent('itemlongpress'")
  })

  it('⭐ 纯工具类 + virtualHost（组视图直接进父级 flex-wrap）', () => {
    expect(SENTENCE_TS).toContain('virtualHost: true')
    expect(existsSync(DIR + 'sentence/sentence.wxss')).toBe(false)
  })
})

describe('两处调用', () => {
  it('⭐ player 用 <sentence>，不再有 data-wi / 旧内联词块', () => {
    expect(PLAYER_WXML).toContain('<sentence')
    expect(PLAYER_WXML).not.toContain('data-wi=')
    expect(PLAYER_TS).toContain('wordVariantOf')
  })

  it('⭐ 连读弧只在录音态出现（浏览态不能画 links）', () => {
    expect(PLAYER_WXML).toContain("links=\"{{phase === 'recording' ? item.links : emptyLinks}}\"")
  })

  it('⭐ 最佳战绩用同一个 <sentence>（不是另一套词块）', () => {
    expect(BEST_WXML).toContain('<sentence')
    expect(BEST_WXML).toContain('sentenceVariants')
    expect(BEST_WXML).not.toContain('pb-word')
  })

  it('⭐⭐ 分数四档只有一个映射：wordVariantOf', () => {
    expect(wordVariantOf('text-score-high')).toBe('green')
    expect(wordVariantOf('text-score-low')).toBe('yellow')
    expect(wordVariantOf('text-score-bad')).toBe('red')
    expect(wordVariantOf('')).toBe('plain')
    expect(wordVariantOf('text-primary')).toBe('plain')
    expect(wordVariantOf('text-score-normal')).toBe('normal')
    /** 旧语义类仍兼容（老数据 / 外部调用） */
    expect(wordVariantOf('text-success')).toBe('green')
    expect(wordVariantOf('text-warning')).toBe('yellow')
    expect(wordVariantOf('text-error')).toBe('red')
  })
})
