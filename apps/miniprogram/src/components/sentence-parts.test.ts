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
 *    · atom 支持 text/punct/link + score-0..90 十档色阶 / plain / underline
 *    · 两层都是 virtualHost（否则宿主节点会把 flex 排版/基线撑歪）
 *    · player 与最佳战绩走同一份 variant 映射，不再各自写红黄绿
 */
describe('sentence-item', () => {
  it('⭐ 支持 text / punct / link 三种 type', () => {
    for (const t of ["type === 'link'", "type === 'punct'"]) expect(ITEM_WXML).toContain(t)
    expect(ITEM_WXML).toContain('{{text}}')
  })

  it('⭐ 支持 plain / underline / score-0…score-90 十档色阶背景', () => {
    expect(ITEM_WXML).toContain("variant === 'underline'")
    for (const t of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]) {
      expect(ITEM_WXML).toContain(`variant === 'score-${t}' ? 'bg-score-${t}/20'`)
    }
    /** 旧的 bad/low/normal/high 四档词块色退役：别在这里再画一条旧路 */
    expect(ITEM_WXML).not.toContain('bg-score-bad/20')
    expect(ITEM_WXML).not.toContain('bg-score-low/20')
    expect(ITEM_WXML).not.toContain('bg-score-high/20')
    expect(ITEM_WXML).not.toContain('bg-score-normal/20')
    expect(ITEM_WXML).not.toContain('bg-opacity-')
    expect(ITEM_WXML).not.toContain('border-b-score-')
    expect(ITEM_WXML).not.toContain('border-b-dotted')
    expect(ITEM_WXML).not.toContain('text-score-')
  })

  it('⭐⭐ 评分只用背景色：词块不带 border / leading-none，也没有评分下划线（underline 只属于 recording）', () => {
    /** 词块容器 = 排版（行高 / 基线）的唯一负责者；评分色只该换背景 */
    const syll = /<view wx:if="\{\{syllables\.length\}\}"[^>]*class="([^"]*)"/.exec(ITEM_WXML)
    const plain = /<view wx:else[^>]*class="([^"]*)"/.exec(ITEM_WXML)
    expect(syll?.[1]).toBeTruthy()
    expect(plain?.[1]).toBeTruthy()
    for (const cls of [syll![1], plain![1]]) {
      expect(cls).not.toContain('border-b-')
      expect(cls).not.toContain('leading-none')
    }
    /**
     * ⚠️ 旧写法把 border-bottom + leading-none 加在词块上 ⇒ 带 trail 标点的词块
     * （标点仍继承句子行高）与同排其他词基线错开（截图 possible / simpler 下沉，B227）。
     */
    expect(ITEM_WXML).not.toContain('leading-none')
    expect(ITEM_WXML).not.toContain('border-b-score-')
    expect(ITEM_WXML).not.toContain('border-b-dotted')
    // 线只切 recording 的 underline，不再按 red / yellow / green / normal 画评分线
    expect(ITEM_WXML).toContain("{{variant === 'underline' ? 'opacity-40' : 'opacity-0'}}")
    expect(ITEM_WXML).toContain('h-[1px] bg-current')
    expect(ITEM_WXML).not.toContain("variant === 'red' ? 'border")
  })

  it('⭐ 逐词评分档只铺 20% 分值色背景（无下划线、无内阴影）；词块 px-[0.14em]（无 py）+ flex gap-[1px]', () => {
    const syll = /<view wx:if="\{\{syllables\.length\}\}"[^>]*class="([^"]*)"/.exec(ITEM_WXML)?.[1] ?? ''
    const plain = /<view wx:else[^>]*class="([^"]*)"/.exec(ITEM_WXML)?.[1] ?? ''
    for (const cls of [syll, plain]) {
      for (const t of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]) {
        expect(cls).toContain(`variant === 'score-${t}' ? 'bg-score-${t}/20'`)
      }
      // 只保留左右内边距 0.14em；上下内边距为 0（py 去掉）
      expect(cls).toContain('px-[0.14em]')
      expect(cls).not.toContain('p-[0.14em]')
      expect(cls).not.toMatch(/(?:^|\s)(?:py|pt|pb)-/)
      expect(cls).not.toContain('p-[1px]')
      expect(cls).not.toContain('px-[0.15em]')
      expect(cls).not.toContain('bg-clip-content')
      expect(cls).not.toContain('shadow-')
      expect(cls).toContain('transition-[opacity,background-color]')
    }
    // 十档背景字面量各两处（有音节 / 无音节两条分支）；plain / underline 无背景
    for (const t of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]) {
      expect(ITEM_WXML.split(`'bg-score-${t}/20'`).length - 1).toBe(2)
    }
    expect(ITEM_WXML).not.toContain('bg-clip-content')
    expect(ITEM_WXML).not.toContain('shadow-[inset')
    expect(ITEM_WXML).not.toContain('bg-page-on/20')
    // sentence 的 flex 容器（player / 最佳战绩）给词块 1px gap
    expect(PLAYER_WXML).toContain('flex flex-wrap gap-[1px]')
    expect(BEST_WXML).toContain('flex flex-wrap items-end gap-[1px]')
  })

  it('⭐ 点击/长按是两个独立开关，detail 都带 index + text', () => {
    expect(ITEM_TS).toContain('tappable')
    expect(ITEM_TS).toContain('longpressable')
    expect(ITEM_TS).toContain("triggerEvent('tap', { index: this.data.index, text: this.data.text })")
    expect(ITEM_TS).toContain("triggerEvent('longpress', { index: this.data.index, text: this.data.text })")
    expect(SENTENCE_TS).toContain('tappable')
    expect(SENTENCE_TS).toContain('longpressable')
    /** 两个开关必须真的传给 sentence-item（只声明不传 = 长按关不掉 / 点不开） */
    expect(SENTENCE_WXML).toContain('tappable="{{tappable}}"')
    expect(SENTENCE_WXML).toContain('longpressable="{{longpressable}}"')
    /**
     * 关闭点击不能顺手把长按也关了（pointer-events-none 会）：词块根（tap / 长按的接收者）不能穿透；
     * 只有金句复述的圆点覆盖层（装饰、不接收手势）允许 pointer-events-none，共两处（有/无音节分支）。
     */
    const wordRoots = [...ITEM_WXML.matchAll(/<view (?:wx:if="\{\{syllables\.length\}\}"|wx:else)[^>]*>/g)].map((m) => m[0])
    expect(wordRoots).toHaveLength(2)
    for (const root of wordRoots) expect(root).not.toContain('pointer-events-none')
    expect(ITEM_WXML.split('pointer-events-none').length - 1).toBe(2)
  })

  it('⭐ 逐词背景色的变化要有过渡（黑→红/黄/绿不瞬切）', () => {
    expect(ITEM_WXML).toContain('transition-[opacity,background-color]')
  })

  it('⭐ 结果态逐词底色依次淡入：有评分色阶的 variant 挂 animate-word-fill，延迟 = index × 60ms', () => {
    const syllTag = /<view wx:if="\{\{syllables\.length\}\}"[^>]*>/.exec(ITEM_WXML)?.[0] ?? ''
    const plainTag = /<view wx:else[^>]*>/.exec(ITEM_WXML)?.[0] ?? ''
    for (const tag of [syllTag, plainTag]) {
      expect(tag).toContain("{{variant !== 'plain' && variant !== 'underline' ? 'animate-word-fill' : ''}}")
      expect(tag).toContain('style="animation-delay:{{index * 60}}ms"')
    }
    // 两条词块分支各一处（标点 / link 分支不应该有）
    expect(ITEM_WXML.split('animate-word-fill').length - 1).toBe(2)
    expect(ITEM_WXML.split('animation-delay').length - 1).toBe(2)
    // plain 与 underline 不在这个集合里 ⇒ 不播结果态动画
    const animateExpr =
      /\{\{(variant !== 'plain' && variant !== 'underline') \? 'animate-word-fill' : ''\}\}/.exec(ITEM_WXML)?.[1] ?? ''
    expect(animateExpr).toContain('plain')
    expect(animateExpr).toContain('underline')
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

  it('⭐ 标点类容器：punct 分支无背景 + 50% 透明；sentence 组件自己拆词块（shared splitWordBlock）', () => {
    const punctBranch = /<block wx:elif="\{\{type === 'punct'\}\}">([\s\S]*?)<\/block>/.exec(ITEM_WXML)?.[1] ?? ''
    expect(punctBranch).toContain('opacity-50')
    expect(punctBranch).not.toContain('bg-score')
    // 拆词块在组件里统一做：WXML 只认组件归一化后的 viewParts
    expect(SENTENCE_TS).toContain('splitWordBlock')
    expect(SENTENCE_TS).toContain('viewParts')
    expect(SENTENCE_TS).toContain('observers:')
    expect(SENTENCE_WXML).toContain('wx:for="{{viewParts}}"')
    // player 因 syllables 需要无标点词形，仍用同一个 shared 函数；最佳战绩只喂原始 word
    expect(PLAYER_TS).toContain('splitWordBlock(w)')
    const BEST_TS = read('../pages/personal-best/index.ts')
    expect(BEST_TS).toContain("lead: '', word: w.text, trail: ''")
    expect(BEST_TS).not.toContain('splitWordPunctuation')
    expect(SENTENCE_WXML).toContain('<sentence-item wx:if="{{item.lead}}" type="punct"')
    expect(SENTENCE_WXML).toContain('<sentence-item wx:if="{{item.trail}}" type="punct"')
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

describe('金句复述（recording 态 masked）', () => {
  it("⭐ 只把字母 / 数字段 opacity-0（两条词块分支各一处）；下划线、标点、连读弧不隐藏", () => {
    expect(ITEM_WXML.split("{{masked && seg.hide ? 'opacity-0' : ''}}").length - 1).toBe(2)
    /** 旧写法整词压 0% 会把 you're / it's 中间撇号也藏掉 —— 不再允许 */
    expect(ITEM_WXML).not.toContain("{{masked ? 'opacity-0' : ''}}")
    expect(ITEM_WXML.split('{{seg.text}}').length - 1).toBe(2)
    /** 标点 / link 分支不带 masked */
    const punctBranch = /<block wx:elif="\{\{type === 'punct'\}\}">([\s\S]*?)<\/block>/.exec(ITEM_WXML)?.[1] ?? ''
    expect(punctBranch).not.toContain('masked')
    const linkBranch = /<block wx:if="\{\{type === 'link'\}\}">([\s\S]*?)<\/block>/.exec(ITEM_WXML)?.[1] ?? ''
    expect(linkBranch).not.toContain('masked')
    /** 单词下划线是词块根的 sibling：只切 variant === 'underline' 的透明度，不被 masked 牵连 */
    expect(ITEM_WXML).toContain("{{variant === 'underline' ? 'opacity-40' : 'opacity-0'}}")
    /** 组件属性与句子渲染器逐词透传 */
    expect(ITEM_TS).toContain('masked: { type: Boolean, value: false }')
    expect(SENTENCE_TS).toContain('masked: { type: Array, value: [] as boolean[] }')
    expect(SENTENCE_WXML).toContain('masked="{{!!masked[index]}}"')
  })

  it('⭐ 词内标点保持显示：隐藏与圆点只看 seg.hide，标点段原样渲染且不盖点', () => {
    /** 圆点层与透明度都挂 seg.hide（字母数字段），标点段永远不透明、不渲染圆点层 */
    expect(ITEM_WXML.split('wx:if="{{masked && seg.hide}}"').length - 1).toBe(2)
    expect(ITEM_WXML.split('{{masked && seg.hide ? \'opacity-0\' : \'\'}}').length - 1).toBe(2)
    /** 每个分段段都是 inline-block relative：圆点按字母段自身宽度铺，不跨到撇号上 */
    expect(ITEM_WXML.split('<view class="inline-block relative">').length - 1).toBe(2)
    expect(ITEM_TS).toContain('splitReciteRuns')
    expect(ITEM_TS).not.toContain('dotPlaceholders(')
  })

  it('⭐ 只有 recording 态传掩码（其他态传 emptyMask），并改复述提示文案', () => {
    expect(PLAYER_WXML).toContain("masked=\"{{phase === 'recording' ? reciteMask : emptyMask}}\"")
    expect(PLAYER_WXML).toContain('看提示复述整句，读完自动结束')
    expect(PLAYER_WXML).not.toContain('录音中，朗读完句子自动结束')
    expect(PLAYER_TS).toContain('pickReciteMask')
    expect(PLAYER_TS).toContain('emptyMask')
    expect(PLAYER_TS).toContain('reciteMask')
  })

  it('⭐ 隐藏词上层覆盖灰色圆点占位：一字符一颗、绝对定位不占布局，原文恢复即消失', () => {
    /** 有音节 / 无音节两条词块分支各一层圆点覆盖（只在 masked 且字母数字段时渲染；恢复后随 wx:if 一起消失） */
    expect(ITEM_WXML.split('wx:if="{{masked && seg.hide}}"').length - 1).toBe(2)
    expect(ITEM_WXML.split('class="absolute inset-0 flex items-center justify-around pointer-events-none"').length - 1).toBe(2)
    expect(ITEM_WXML.split('flex-none w-[0.12em] h-[0.12em] rounded-full bg-current opacity-30').length - 1).toBe(2)
    expect(ITEM_WXML.split('wx:for="{{seg.dots}}"').length - 1).toBe(2)
    /** 圆点层不带任何占位尺寸 / 边框（绝对 inset-0 覆盖，不参与排版 ⇒ 词块宽度与换行不变） */
    const dots = ITEM_WXML.match(/<view wx:for="\{\{seg\.dots\}\}"[^>]*>/g) ?? []
    expect(dots).toHaveLength(2)
    for (const tag of dots) {
      expect(tag).not.toMatch(/\b(?:p|m)[trblxy]?-\[/)
      expect(tag).toContain('bg-current opacity-30')
    }
    expect(ITEM_TS).toContain('splitReciteRuns')
    expect(ITEM_TS).toContain('viewSyllables')
    expect(ITEM_TS).toContain('textSegments')
  })

  it('⭐ 首页首次参与按钮文案是「复述金句，说出腔调」', () => {
    expect(PLAYER_WXML).toContain('复述金句，说出腔调')
    expect(PLAYER_WXML).not.toContain('说出你的腔调')
  })

  it('⭐⭐ 录音态下划线按单词为单位：每个词块根一条整词连续线，音节循环内不再画线', () => {
    const lines = ITEM_WXML.match(/<view class="absolute left-\[5%\] right-\[5%\] bottom-0 h-\[1px\] bg-current[^"]*"><\/view>/g) ?? []
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toContain("{{variant === 'underline' ? 'opacity-40' : 'opacity-0'}}")
    }
    /** 两条词块分支的根都 relative：绝对定位的整词线相对整个词块，而不是某个音节 */
    const wordRoots = [...ITEM_WXML.matchAll(/<view (?:wx:if="\{\{syllables\.length\}\}"|wx:else)[^>]*>/g)].map((m) => m[0])
    expect(wordRoots).toHaveLength(2)
    for (const root of wordRoots) expect(root).toContain('relative')
    /** 音节循环体里只有文字与圆点占位，没有下划线元素（不按音节切短线） */
    const loop = /<view wx:for="\{\{viewSyllables\}\}"[^>]*>([\s\S]*?)<\/view>\s*<\/view>/.exec(ITEM_WXML)?.[0] ?? ''
    expect(loop).toContain('syl.segments')
    expect(loop).not.toContain("variant === 'underline'")
    expect(loop).not.toContain('h-[1px] bg-current')
    expect(ITEM_WXML).not.toContain("variant === 'underline' ? 'border-b-[1px]")
    expect(ITEM_TS).toContain('按**单词**为单位')
  })
})

describe('两处调用', () => {
  it('⭐ player 用 <sentence>，不再有 data-wi / 旧内联词块', () => {
    expect(PLAYER_WXML).toContain('<sentence')
    expect(PLAYER_WXML).not.toContain('data-wi=')
    expect(PLAYER_TS).toContain('wordVariantOf')
  })

  it('⭐ 播放/确认页词块行高 1.32（sentence 默认值同步；最佳战绩仍固定 64rpx）', () => {
    expect(PLAYER_WXML).toContain('lineHeight="1.32"')
    expect(SENTENCE_TS).toContain("lineHeight: { type: String, value: '1.32' }")
    expect(BEST_WXML).toContain('lineHeight="64rpx"')
  })

  it('⭐ 连读弧只在录音态出现（浏览态不能画 links）', () => {
    expect(PLAYER_WXML).toContain("links=\"{{phase === 'recording' ? item.links : emptyLinks}}\"")
  })

  it('⭐ 最佳战绩用同一个 <sentence>（不是另一套词块）', () => {
    expect(BEST_WXML).toContain('<sentence')
    expect(BEST_WXML).toContain('sentenceVariants')
    expect(BEST_WXML).not.toContain('pb-word')
  })

  it('⭐⭐ 逐词色阶只有一个映射：wordVariantOf 只放行 score-0…score-90', () => {
    for (const t of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]) {
      expect(wordVariantOf(`score-${t}`)).toBe(`score-${t}`)
    }
    /** 旧四档 / 任意不认识的字符串不能冒充一个分数档（一律 plain，不铺色） */
    expect(wordVariantOf('')).toBe('plain')
    expect(wordVariantOf('text-score-high')).toBe('plain')
    expect(wordVariantOf('normal')).toBe('plain')
    expect(wordVariantOf('score-100')).toBe('plain')
  })
})
