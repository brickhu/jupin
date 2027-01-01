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
  it('⭐ 支持 text / punct / link / pause 四种 type', () => {
    for (const t of ["type === 'link'", "type === 'punct'", "type === 'pause'"])
      expect(ITEM_WXML).toContain(t)
    expect(ITEM_WXML).toContain('{{text}}')
  })

  it('⭐ 停顿是词界浮动标记（绝对定位），不在词块流里占位置', () => {
    expect(SENTENCE_WXML).toContain('type="pause"')
    // 不允许再作为行内文字插进词块（那会占排版宽）
    expect(SENTENCE_WXML).not.toContain('wordPauseAfter[index]}}" class="mx-1')
    const pauseBranch = /<block wx:elif="\{\{type === 'pause'\}\}">([\s\S]*?)<\/block>/.exec(ITEM_WXML)?.[1] ?? ''
    expect(pauseBranch).toContain('absolute')
    expect(pauseBranch).toContain('left-full')
    // 朗读页不再画“失爆”等词间文字标签（结构数据仍在，只是不展示）
    expect(SENTENCE_WXML).not.toContain('type="after"')
    expect(ITEM_WXML).not.toContain("type === 'after'")
  })

  it('⭐ 弱读和失爆只挂 opacity-50（不加粗）：不再同时出现 opacity-100，避免真机样式顺序把弱读盖成不透明', () => {
    expect(ITEM_WXML).toContain("{{dim || stress === -1 || after === 'unreleased' ? 'opacity-50' : ''}}")
    expect(ITEM_WXML).not.toContain("dim ? 'opacity-50' : 'opacity-100'")
    expect(ITEM_WXML).not.toContain("stress === -1 ? 'opacity-50' : ''")
    // 朗读页不加粗：加粗会改词块宽度，从浏览态切录音态会跳布局
    expect(ITEM_WXML).not.toContain('font-bold')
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
    // 关闭点击不能顺手把长按也关了（pointer-events-none 会）
    expect(ITEM_WXML).not.toContain('pointer-events-none')
  })

  it('⭐ 逐词背景色的变化要有过渡（黑→红/黄/绿不瞬切）', () => {
    expect(ITEM_WXML).toContain('transition-[opacity,background-color]')
  })

  it('⭐ 结果态逐词底色用 CSS transition：reveal 控制评分底色，延迟 = index × 60ms、时长 240ms', () => {
    const syllTag = /<view wx:if="\{\{syllables\.length\}\}"[^>]*>/.exec(ITEM_WXML)?.[0] ?? ''
    const plainTag = /<view wx:else[^>]*>/.exec(ITEM_WXML)?.[0] ?? ''
    for (const tag of [syllTag, plainTag]) {
      expect(tag).toContain("reveal && variant === 'score-0' ? 'bg-score-0/20'")
      expect(tag).toContain("reveal && variant === 'score-90' ? 'bg-score-90/20'")
      expect(tag).toContain("'bg-transparent'")
      expect(tag).toContain(
        'style="transition-duration:260ms,240ms;transition-delay:0ms,{{reveal ? index * 60 : 0}}ms"',
      )
      expect(tag).not.toContain('animate-word-fill')
      expect(tag).not.toContain('animation-delay')
    }
    // 两条词块分支各一处（标点 / link 分支不应该有）
    expect(ITEM_WXML.split('animate-word-fill').length - 1).toBe(0)
    expect(ITEM_WXML.split('animation-delay').length - 1).toBe(0)
    expect(ITEM_WXML.split('transition-delay:0ms,').length - 1).toBe(2)
    // 词块常驻，sentence 通过内部 revealed 控制目标态；不靠 wx:if 重建词块
    expect(SENTENCE_TS).toContain('reveal: { type: Boolean, value: true }')
    expect(SENTENCE_TS).toContain('revealed: false')
    expect(SENTENCE_WXML).toContain('reveal="{{revealed}}"')
  })

  it('⭐ pop 的 scale 放在词块 view 上（Skyline 下 text transform 不可靠）', () => {
    expect(SENTENCE_WXML).toContain("item.index === popWord ? 'scale-105' : 'scale-100'")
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

  it('⭐ 标点类容器：punct 分支无背景 + 50% 透明；sentence 组件自己拆词块（shared splitWordBlocks）', () => {
    const punctBranch = /<block wx:elif="\{\{type === 'punct'\}\}">([\s\S]*?)<\/block>/.exec(ITEM_WXML)?.[1] ?? ''
    expect(punctBranch).toContain('opacity-50')
    expect(punctBranch).not.toContain('bg-score')
    // 拆词块在组件里统一做：WXML 只认组件归一化后的 viewParts
    expect(SENTENCE_TS).toContain('splitWordBlocks')
    expect(SENTENCE_TS).toContain('viewParts')
    expect(SENTENCE_TS).toContain('observers:')
    expect(SENTENCE_WXML).toContain('wx:for="{{viewParts}}" wx:key="key"')
    expect(SENTENCE_WXML).toContain('index="{{item.index}}"')
    expect(SENTENCE_WXML).toContain('variants[item.index]')
    expect(SENTENCE_WXML).toContain('item.markAfter')
    expect(SENTENCE_TS).toContain('markAfter')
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

describe('录音态不再隐藏词块（原金句复述已撤掉）', () => {
  it('⭐⭐ 隐藏词 / 掩码 / 圆点整条链路已删除：整句文字始终完整显示，无 opacity-0 隐藏', () => {
    for (const src of [ITEM_WXML, ITEM_TS, SENTENCE_WXML, SENTENCE_TS, PLAYER_WXML, PLAYER_TS]) {
      expect(src).not.toContain('masked')
      expect(src).not.toContain('recite')
      expect(src).not.toContain('Recite')
      expect(src).not.toContain('seg.hide')
      expect(src).not.toContain('seg.dots')
      expect(src).not.toContain('textSegments')
      expect(src).not.toContain('viewSyllables')
    }
    expect(ITEM_TS).not.toContain('splitReciteRuns')
    expect(ITEM_TS).not.toContain('dotPlaceholders')
    expect(existsSync(DIR + '../lib/recite-hide.ts')).toBe(false)
    expect(existsSync(DIR + 'sentence-item/sentence-item.dots.test.ts')).toBe(false)
    /** 词块文字不带整词 opacity-0；圆点占位层已删 */
    expect(ITEM_WXML).not.toContain("{{masked ? 'opacity-0' : ''}}")
    expect(ITEM_WXML).not.toContain('rounded-full bg-current opacity-30')
    expect(ITEM_WXML).toContain('{{syl.pre}}{{syl.lead}}{{syl.rest}}')
    expect(ITEM_WXML).toContain('<text>{{text}}</text>')
    /** 录音态不再有掩码属性透传 */
    expect(SENTENCE_WXML).not.toContain('masked=')
    expect(PLAYER_WXML).not.toContain('masked=')
  })

  it('⭐ 首页首次参与按钮文案是「跟读金句，挑战上榜」；录音提示回到普通朗读', () => {
    expect(PLAYER_WXML).toContain('{{copy.followChallengeSlogan}}')
    expect(PLAYER_WXML).not.toContain('复述金句')
    expect(PLAYER_WXML).not.toContain('说出你的腔调')
    expect(PLAYER_WXML).toContain('{{copy.recordingTip}}')
    expect(PLAYER_WXML).not.toContain('看提示复述整句')
  })

  it('⭐⭐ 录音态下划线仍按单词为单位：每个词块根一条整词连续线，音节循环内不画线', () => {
    const lines = ITEM_WXML.match(/<view class="absolute left-\[5%\] right-\[5%\] bottom-0 h-\[1px\] bg-current[^"]*"><\/view>/g) ?? []
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toContain("{{variant === 'underline' ? 'opacity-40' : 'opacity-0'}}")
    }
    /** 两条词块分支的根都 relative：绝对定位的整词线相对整个词块，而不是某个音节 */
    const wordRoots = [...ITEM_WXML.matchAll(/<view (?:wx:if="\{\{syllables\.length\}\}"|wx:else)[^>]*>/g)].map((m) => m[0])
    expect(wordRoots).toHaveLength(2)
    for (const root of wordRoots) expect(root).toContain('relative')
    /** 音节循环体里只有文字，没有下划线元素（不按音节切短线） */
    const loop = /<view wx:for="\{\{syllables\}\}"[^>]*>([\s\S]*?)<\/view>/.exec(ITEM_WXML)?.[0] ?? ''
    expect(loop).toContain('{{syl.pre}}{{syl.lead}}{{syl.rest}}')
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
