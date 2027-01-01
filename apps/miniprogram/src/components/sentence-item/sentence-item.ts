/**
 * ⭐ 句子原子：文字 / 标点 / 连读弧。
 *
 * type    text | punct | link | pause（pause 是浮在词界的绝对定位标记，不占布局）
 * variant plain | underline | score-0 … score-90
 *   · plain = 未评分：不铺背景
 *   · underline = 录音态单词下划线（按单词为单位、整词一条；不铺评分背景）
 *   · score-N = 词分 0–90 十档色阶；背景 class 用 WXML 字面量（动态 TS 字符串不会经历 slash 改写）
 * ⚠️ **结果标色只用背景色**：不画下划线（下划线只属于 recording）。
 *    `score.0..90` 是 hex ⇒ 直接用 Uno 的 `/20`（rgba(var(--colors-score-0-rgb), .2) 等）。
 * ⭐ 有评分 variant 的词块由 `reveal` 控制评分底色：词块常驻，用 CSS transition
 *    从透明过渡到分值色（内联 transition-delay = index * 60ms、时长 240ms）。
 *    `reveal=false` 时保持透明；plain / underline 永远不铺评分底色。
 * ⚠️ 下划线按**单词**为单位（不是音节），每个词块根一条连续的**绝对定位**线（不占布局）：不能改词块的行高 / 边框，
 *    否则带标点的词会与同排其他词的基线错开（B227）。
 * ⚠️ 词块左右内边距各 0.14em（px-[0.14em]），上下无内边距（py 0）；调用方 flex-wrap 容器给 1px gap（B231）。
 * dim        = 阅读推进的瞬时态（还没读到）
 *
 * ⚠️ 它**不知道 phase、不改状态**：父级 sentence 把当前状态翻成 props。
 * ⚠️ virtualHost：去掉宿主节点，文字直接参与父级的 flex 排版。
 */
Component({
  options: { virtualHost: true },

  properties: {
    type: { type: String, value: 'text' },
    /** link 是否显示；false 也保留 DOM，只做透明度过渡 */
    show: { type: Boolean, value: false },
    /** 是否允许铺评分底色（目标态）；由 sentence 的内部 reveal 节奏驱动 */
    reveal: { type: Boolean, value: true },
    variant: { type: String, value: 'plain' },
    /** 录音态读法：-1 弱读 → 变淡；1 重读只是普通不透明（不加粗，避免改尺寸/布局） */
    stress: { type: Number, value: 0 },
    /** 词间音变：'unreleased'（失爆）同样用透明度表示，不再画文字标签 */
    after: { type: String, value: '' },
    text: { type: String, value: '' },
    syllables: { type: Array, value: [] as { pre: string; lead: string; rest: string }[] },
    index: { type: Number, value: 0 },
    /** 关闭词块点击回调（不影响长按） */
    tappable: { type: Boolean, value: true },
    /** 关闭词块长按回调（浏览页的词面板走这个） */
    longpressable: { type: Boolean, value: true },
    dim: { type: Boolean, value: false },
  },

  methods: {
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
