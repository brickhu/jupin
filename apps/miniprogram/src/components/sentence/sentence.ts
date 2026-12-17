/**
 * ⭐ 句子渲染器（player / 最佳战绩共用）。
 *
 * parts    = [{ lead, word, trail, syllables? }]（标点在词两侧，下标与词一一对应）
 * variants = ['normal' | 'red' | 'yellow' | 'green']（逐词评分色；缺省 plain 不画线）
 * links    = 与 parts 对齐的连读标记（真值 = 画一条弧）
 * recording= true 时文字走音节下划线（underline）
 * activeWord / popWord = 阅读推进态：未读 50% / 刚到 1.05 倍
 * ⚠️ variants 的逐词评分标色只用词块背景（20% 分值色），不画下划线；下划线只属于 recording。
 * ⭐ confirm / 最佳战绩的结果态里，评分词块的底色按词序依次淡入（sentence-item 的 animate-word-fill +
 *    index 驱动的 animation-delay）。plain / underline 不动 —— 所以只有结果态会播。
 * ⚠️ 调用方的 flex-wrap 容器要带 gap-[1px]（词块间 1px）：player / 最佳战绩两处都是。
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
    lineHeight: { type: String, value: '1.32' },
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
