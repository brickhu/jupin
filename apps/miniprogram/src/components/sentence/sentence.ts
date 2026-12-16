/**
 * ⭐ 句子渲染器（player / 最佳战绩共用）。
 *
 * parts    = [{ lead, word, trail, syllables? }]（标点在词两侧，下标与词一一对应）
 * variants = ['normal' | 'red' | 'yellow' | 'green']（逐词评分色；缺省 plain 不画线）
 * links    = 与 parts 对齐的连读标记（真值 = 画一条弧）
 * recording= true 时文字走音节下划线（underline）
 * activeWord / popWord = 阅读推进态：未读 50% / 刚到 1.05 倍
 * ⚠️ 逐词评分线（variants）与录音的音节线同一套排版：线绝对定位、不占布局；只换线型 / 颜色。
 *
 * ⚠️ 它**不判断 phase、不调接口**：player 把 phase 翻成 props，最佳战绩只传 parts + variants。
 * ⚠️ virtualHost：让每组词块直接成为父级 flex-wrap 的子项，避免宿主节点把行高/基线撑歪。
 */
Component({
  options: { virtualHost: true },

  properties: {
    parts: { type: Array, value: [] as { lead: string; word: string; trail: string; syllables?: unknown[] }[] },
    links: { type: Array, value: [] as boolean[] },
    variants: { type: Array, value: [] as string[] },
    recording: { type: Boolean, value: false },
    /** 整句的词块点击开关（false ⇒ 不抛 itemtap；长按不受影响） */
    tappable: { type: Boolean, value: true },
    /** 整句的词块长按开关（false ⇒ 不抛 itemlongpress） */
    longpressable: { type: Boolean, value: true },
    activeWord: { type: Number, value: -1 },
    popWord: { type: Number, value: -1 },
    fontRpx: { type: Number, value: 32 },
    lineHeight: { type: String, value: '1.34' },
  },

  methods: {
    onItemTap(e: WechatMiniprogram.CustomEvent<{ index?: number }>): void {
      this.triggerEvent('itemtap', e.detail)
    },
    onItemLong(e: WechatMiniprogram.CustomEvent<{ index?: number }>): void {
      this.triggerEvent('itemlongpress', e.detail)
    },
  },
})
