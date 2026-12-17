/**
 * ⭐ 句子原子：文字 / 标点 / 连读弧。
 *
 * type    text | punct | link
 * variant plain | normal | underline | red | yellow | green
 *   · normal = 60–84 的正常分：score-normal 的 20% 背景
 *   · red / yellow / green = 逐词评分色（映射到 theme.colors.score 的 bad/low/high 的 20% 背景）
 *   · plain = 未评分：不铺背景
 *   · underline = 录音态音节线
 * ⚠️ **结果标色只用背景色**：normal / red / yellow / green 不再画下划线（下划线只属于 recording）。
 *    `score.normal` 是 hex（有 -rgb 通道）⇒ 直接用 Uno 的 `/20`（rgba(var(--colors-score-normal-rgb), .2)）。
 * ⭐ 四种评分词块还带 `animate-word-fill`：进入结果态时底色按 `index` 逐个淡入
 *    （`animation-delay:index * 60ms` 内联在词块上；keyframes / 时长见 uno.config.mjs）。
 *    plain / underline 不带这个类 —— 未评分与录音态不播逐个上色。
 * ⚠️ 下划线仍画在词块内的**绝对定位**元素上（不占布局）：不能改词块的行高 / 边框，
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
    variant: { type: String, value: 'plain' },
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
