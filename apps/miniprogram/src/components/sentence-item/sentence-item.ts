/**
 * ⭐ 句子原子：文字 / 标点 / 连读弧。
 *
 * type    text | punct | link
 * variant normal | underline | red | yellow | green
 *   · red / yellow / green = 逐词评分色（最佳战绩、confirm 共用）
 *   · underline = 录音态音节线
 * dim / pop  = 阅读推进的两种瞬时态（还没读到 / 刚到这个词）
 *
 * ⚠️ 它**不知道 phase、不改状态**：父级 sentence 把当前状态翻成 props。
 * ⚠️ virtualHost：去掉宿主节点，文字直接参与父级的 flex 排版。
 */
Component({
  options: { virtualHost: true },

  properties: {
    type: { type: String, value: 'text' },
    variant: { type: String, value: 'normal' },
    text: { type: String, value: '' },
    syllables: { type: Array, value: [] as { pre: string; lead: string; rest: string }[] },
    index: { type: Number, value: 0 },
    /** 关闭词块点击（true 时 catchtap 不吞事件，点按穿透给父级句子） */
    tappable: { type: Boolean, value: true },
    dim: { type: Boolean, value: false },
    pop: { type: Boolean, value: false },
  },

  methods: {
    onTap(): void {
      if (!this.data.tappable) return
      this.triggerEvent('tap', { index: this.data.index, text: this.data.text })
    },
    onLong(): void {
      this.triggerEvent('longpress', { index: this.data.index })
    },
  },
})
