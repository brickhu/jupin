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
 * masked     = 金句复述：只把单词里的字母 / 数字透明度压到 0%（占位宽度不变；词内标点保持显示，
 *              外侧标点 / 单词下划线 / 连读弧照常），同时在隐藏字符位置上层绝对覆盖等量灰色圆点
 *              （一个字母或数字一颗；词内标点不盖圆点；不参与排版、不改宽度）
 *
 * ⚠️ 它**不知道 phase、不改状态**：父级 sentence 把当前状态翻成 props。
 * ⚠️ virtualHost：去掉宿主节点，文字直接参与父级的 flex 排版。
 */
import { splitReciteRuns, type ReciteSegment } from '../../lib/syllable-view'

/** 音节视图 + 复述分段（字母 / 数字段隐藏并盖圆点，词内标点段保持显示） */
interface DotSyllable {
  segments: ReciteSegment[]
}

Component({
  options: { virtualHost: true },

  data: {
    /** 带复述分段的音节视图（WXML 只认这一份；观察 syllables 同步） */
    viewSyllables: [] as DotSyllable[],
    /** 无音节分支（最佳战绩页）的复述分段 */
    textSegments: [] as ReciteSegment[],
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
    /** ⭐ recording 的金句复述：true ⇒ 只隐藏字母 / 数字（`opacity-0` + 圆点），词内标点 / 外侧标点 / 下划线保持 */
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
    /** 按词形预备复述分段：字母数字段（带圆点数）与词内标点段（显示、无圆点） */
    syncDots(): void {
      const syllables = (this.data.syllables || []) as { pre?: string; lead?: string; rest?: string }[]
      const viewSyllables: DotSyllable[] = syllables.map((s) => ({
        segments: splitReciteRuns(String(s.pre || '') + String(s.lead || '') + String(s.rest || '')),
      }))
      this.setData({ viewSyllables, textSegments: splitReciteRuns(String(this.data.text || '')) })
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
