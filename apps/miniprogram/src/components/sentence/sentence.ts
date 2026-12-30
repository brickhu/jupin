/**
 * ⭐ 句子渲染器（player / 最佳战绩共用）。
 *
 * parts    = [{ lead, word, trail, syllables? }]（标点在词两侧，下标与词一一对应）
 * variants = ['score-0' | … | 'score-90']（逐词 10 档色阶；缺省 plain 不上色）
 * links    = 与 parts 对齐的连读标记（真值 = 画一条弧）
 * recording= true 时词块走单词下划线（underline，按单词为单位、整词一条）
 * activeWord / popWord = 阅读推进态：未读 50% / 刚到 1.05 倍
 * ⚠️ variants 的逐词评分标色只用词块背景（20% 分值色），不画下划线；下划线只属于 recording 的单词下划线。
 *    variant 直接传 `score-0..90`，sentence-item.wxml 用字面量翻成 `bg-score-N/20`（避开 slash 重写）。
 * ⭐ confirm / 最佳战绩的结果态里，评分词块的底色按词序依次淡入（sentence-item 的 animate-word-fill +
 *    index 驱动的 animation-delay）。plain / underline 不动 —— 所以只有结果态会播。
 * ⚠️ 调用方的 flex-wrap 容器要带 gap-[1px]（词块间 1px）：player / 最佳战绩两处都是。
 *
 * ⭐ **组件自己拆词块**：把 word 里粘着的词首 / 词尾标点拆到 lead / trail，并把词内 dash
 *    拆成多个可点词块（shared `splitWordBlocks`，与分享卡 Canvas 同一套逻辑）；
 *    调用方传原始 word 即可，已经拆过的也幂等。
 *    （未拆标点的词块会把标点一起铺进评分背景，标点类容器应当是 无背景 + 50% 透明。）
 *
 * ⚠️ 它**不判断 phase、不调接口**：player 把 phase 翻成 props，最佳战绩只传 parts + variants。
 * ⚠️ virtualHost：让每组词块直接成为父级 flex-wrap 的子项，避免宿主节点把行高/基线撑歪。
 */
import { splitWordBlocks } from '@jushuo/shared'

interface SentencePart {
  lead?: string
  word?: string
  trail?: string
  syllables?: unknown[]
  /** 原 token 下标（展示兜底把词内 dash 拆成多块时，各子块共用它） */
  index?: number
  /** link / pause 等词后标记只在原 token 的最后一个子块显示 */
  markAfter?: boolean
  /** wx:key（子块可能共享 index，不能拿 index 当 key） */
  key?: string
}

/** 传入的 word 可能带标点（最佳战绩）或已经拆好（player）：统一归到 lead / word / trail。 */
function splitSentenceParts(parts: SentencePart[]): SentencePart[] {
  const out: SentencePart[] = []
  const list = Array.isArray(parts) ? parts : []
  list.forEach((part, sourceIndex) => {
    const pieces = splitWordBlocks(part)
    const split = pieces.length > 1
    pieces.forEach((piece, i) => {
      out.push({
        ...part,
        ...piece,
        syllables: split ? [] : part.syllables,
        index: sourceIndex,
        markAfter: i === pieces.length - 1,
        key: sourceIndex + ':' + i,
      })
    })
  })
  return out
}

Component({
  options: { virtualHost: true },

  data: {
    /** 组件侧归一化后的 parts（WXML 只认这一份） */
    viewParts: [] as SentencePart[],
  },

  properties: {
    parts: { type: Array, value: [] as SentencePart[] },
    links: { type: Array, value: [] as boolean[] },
    /** study v2 读法（录音态）：与 parts 一一对应的重读/弱读、词后停顿 */
    wordStress: { type: Array, value: [] as number[] },
    wordPauseAfter: { type: Array, value: [] as string[] },
    wordAfter: { type: Array, value: [] as string[] },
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

  lifetimes: {
    attached() {
      this.syncViewParts()
    },
  },

  observers: {
    parts() {
      this.syncViewParts()
    },
  },

  methods: {
    syncViewParts(): void {
      this.setData({ viewParts: splitSentenceParts(this.data.parts as SentencePart[]) })
    },

    onItemTap(e: WechatMiniprogram.CustomEvent<{ index?: number }>): void {
      this.triggerEvent('itemtap', e.detail)
    },
    onItemLong(e: WechatMiniprogram.CustomEvent<{ index?: number }>): void {
      this.triggerEvent('itemlongpress', e.detail)
    },
  },
})
