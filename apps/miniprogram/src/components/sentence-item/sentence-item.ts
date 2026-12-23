/**
 * ⭐ 句子原子：文字 / 标点 / 连读弧。
 *
 * type    text | punct | link
 * variant plain | underline | score-0 … score-90
 *   · plain = 未评分：不铺背景
 *   · underline = 录音态单词下划线（按单词为单位、整词一条；不铺评分背景）
 *   · score-N = 词分 0–90 十档色阶；背景 class 用 WXML 字面量（动态 TS 字符串不会经历 slash 改写）
 * ⚠️ **结果标色只用背景色**：不画下划线（下划线只属于 recording）。
 *    `score.0..90` 是 hex ⇒ 直接用 Uno 的 `/20`（rgba(var(--colors-score-0-rgb), .2) 等）。
 * ⭐ 有评分 variant 的词块还带 `animate-word-fill`：进入结果态时底色按 `index` 逐个淡入
 *    （`animation-delay:index * 60ms` 内联在词块上；keyframes / 时长见 uno.config.mjs）。
 *    plain / underline 不带这个类 —— 未评分与录音态不播逐个上色。
 * ⚠️ 下划线按**单词**为单位（不是音节），每个词块根一条连续的**绝对定位**线（不占布局）：不能改词块的行高 / 边框，
 *    否则带标点的词会与同排其他词的基线错开（B227）。
 * ⚠️ 词块左右内边距各 0.14em（px-[0.14em]），上下无内边距（py 0）；调用方 flex-wrap 容器给 1px gap（B231）。
 * dim        = 阅读推进的瞬时态（还没读到）
 * masked     = 金句复述：只把单词字符的透明度压到 0%（占位宽度不变；单词下划线 / 标点 / 连读弧照常显示），
 *              同时在字符位置上层绝对覆盖等量灰色圆点占位（一字符一颗，不参与排版、不改宽度）
 *
 * ⚠️ 它**不知道 phase、不改状态**：父级 sentence 把当前状态翻成 props。
 * ⚠️ virtualHost：去掉宿主节点，文字直接参与父级的 flex 排版。
 */
import { dotPlaceholders } from '../../lib/syllable-view'

/** 音节视图 + 圆点占位（圆点颗数 = 该音节字符数） */
interface DotSyllable {
  pre: string
  lead: string
  rest: string
  dots: number[]
}

Component({
  options: { virtualHost: true },

  data: {
    /** 带圆点占位的音节视图（WXML 只认这一份；观察 syllables 同步） */
    viewSyllables: [] as DotSyllable[],
    /** 无音节分支（最佳战绩页）的圆点占位 */
    textDots: [] as number[],
  },

  properties: {
    type: { type: String, value: 'text' },
    /** link 是否显示；false 也保留 DOM，只做透明度过渡 */
    show: { type: Boolean, value: false },
    variant: { type: String, value: 'plain' },
    text: { type: String, value: '' },
    syllables: { type: Array, value: [] as { pre: string; lead: string; rest: string }[] },
    index: { type: Number, value: 0 },
    /** 关闭词块点击回调（不影响长按） */
    tappable: { type: Boolean, value: true },
    /** 关闭词块长按回调（浏览页的词面板走这个） */
    longpressable: { type: Boolean, value: true },
    dim: { type: Boolean, value: false },
    /** ⭐ recording 的金句复述：true ⇒ 只隐藏这个单词的字符（`opacity-0`），不隐藏下划线 / 标点 */
    masked: { type: Boolean, value: false },
  },

  lifetimes: {
    attached() {
      this.syncDots()
    },
  },

  observers: {
    'syllables, text'() {
      this.syncDots()
    },
  },

  methods: {
    /** 按词形字符位置预备圆点（只在 masked 时由 WXML 画出来；绝对定位覆盖，不占宽度） */
    syncDots(): void {
      const syllables = (this.data.syllables || []) as { pre?: string; lead?: string; rest?: string }[]
      const viewSyllables: DotSyllable[] = syllables.map((s) => {
        const pre = String(s.pre || '')
        const lead = String(s.lead || '')
        const rest = String(s.rest || '')
        return { pre, lead, rest, dots: dotPlaceholders(pre + lead + rest) }
      })
      this.setData({ viewSyllables, textDots: dotPlaceholders(String(this.data.text || '')) })
    },

    onTap(): void {
      if (!this.data.tappable) return
      this.triggerEvent('tap', { index: this.data.index, text: this.data.text })
    },
    onLong(): void {
      if (!this.data.longpressable) return
      this.triggerEvent('longpress', { index: this.data.index, text: this.data.text })
    },
  },
})
