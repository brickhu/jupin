/**
 * ⭐ 句子原子：文字 / 标点 / 连读弧。
 *
 * type    text | punct | link
 * variant plain | normal | underline | red | yellow | green
 *   · normal = 60–84 的正常分：page-on 点状下划线
 *   · red / yellow / green = 逐词评分色（映射到 theme.colors.score 的 bad/low/high 的点状下划线）
 *   · plain = 未评分：不画下划线
 *   · underline = 录音态音节线
 * ⚠️ 所有线都画在词块内的**绝对定位**元素上（不占布局）：variant 只换线型和线色，
 *    不能改词块的行高 / padding / 边框，否则带标点的词会与同排其他词的基线错开（B227）。
 * ⚠️ red / yellow / green / normal 还给词块容器铺各自分值色的 30% 背景（normal = page-on/30，
 *    score.normal 是 var 别名，Uno 的 /30 对 var 值不生效）；recording / plain 不铺。
 *    背景只铺内容区（bg-clip-content）：左右 px-[0.15em] 的内边距不吃色，词块之间才有间隙。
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
