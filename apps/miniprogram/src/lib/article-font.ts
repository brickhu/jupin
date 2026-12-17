/**
 * 句子屏（首页 `<player>`）的**字号 × 高度预算** —— 纯函数，可单测。
 *
 * 词块区的字号不再只看正文长度：整屏除词块之外还要放译文（可能带 ` — author`）、
 * 底部动作行（头像人数 + 收藏 / 分享 / 详情），以及按钮容器上方的留白（`pb-[260rpx]`）。
 * 字号太大或译文太长时，译文 / 署名会被挤进按钮容器甚至被屏幕裁掉 ——
 * 所以这里把词块区的目标高度先减掉其它部分，再用原来的平方根估算法算字号。
 *
 * 布局常量与 `components/player/player.wxml` 对齐：
 *   · 内容左右 padding 56rpx、底部 padding 260rpx；
 *   · 译文 text-sm（28rpx）行高 1.7 → 47.6rpx；上距 40rpx；缩进取字号最大时的 10rpx（64×0.15）算宽；
 *   · 底部动作行 = 上距 24rpx + 高 64rpx（size sm = spacing-xl）。
 * 这些值大了就少给词块一点高度（安全），不要反过来让译文被裁。
 */
import { translationWithAuthor } from './article-text'

/** 内容区内宽（750rpx 屏宽 − 左右各 56rpx） */
const CONTENT_WIDTH_RPX = 750 - 56 * 2
/** 译文左右缩进取字号 64rpx 时的值（round(64 × 0.15) = 10rpx） */
const TRANSLATION_INSET_MAX_RPX = 10
/** `<text class="text-sm leading-[1.7]">`：28rpx × 1.7 */
const TRANSLATION_FONT_RPX = 28
const TRANSLATION_LINE_RPX = TRANSLATION_FONT_RPX * 1.7
/** 译文区上方的 `mt-[40rpx]` */
const TRANSLATION_GAP_RPX = 40
/** 内容容器的 `pb-[260rpx]`（按钮容器占位 + 上方留白） */
const CONTENT_BOTTOM_RPX = 260
/** 词块区上方 padding 的最大值：round(64 × 0.8) */
const WORD_TOP_MAX_RPX = 51
/** 译文下方一行：上距 24rpx + 头像 / 动作按钮行高 64rpx */
const META_ROW_RPX = 24 + 64
/** 没有其它内容时，词块区的目标高度：屏高的 38%（沿用旧口径） */
const WORD_TARGET_RATIO = 0.38
/** 旧字号估算用的平均字宽（em）与行高系数 */
const WORD_CHAR_EM = 0.5
const WORD_LINE_FACTOR = 1.35

const FONT_MIN_RPX = 40
const FONT_MAX_RPX = 64

/** 一个字符的大致占位宽（em）：全角 1em；英文 / 数字 / 常见标点 0.6em；空格 0.3em */
function charEm(ch: string): number {
  if (ch === ' ') return 0.3
  const code = ch.codePointAt(0) ?? 0
  if (code >= 0x2e80) return 1
  return 0.6
}

/** 按「字符占位宽 / 行宽」贪心折行，返回估算的行数（空串 = 0 行） */
export function visualLineCount(text: string, widthRpx: number, fontRpx: number): number {
  if (!text) return 0
  const maxUnits = Math.max(1, widthRpx / Math.max(1, fontRpx))
  let lines = 1
  let used = 0
  for (const ch of text) {
    if (ch === '\n') {
      lines += 1
      used = 0
      continue
    }
    const em = charEm(ch)
    if (used > 0 && used + em > maxUnits) {
      lines += 1
      used = em
    } else {
      used += em
    }
  }
  return lines
}

/** 译文（含署名）按字号 f 折行时估算的行数 */
export function translationLineCount(
  translation: string | null | undefined,
  author: string | null | undefined,
  widthRpx: number = CONTENT_WIDTH_RPX - TRANSLATION_INSET_MAX_RPX * 2,
  fontRpx: number = TRANSLATION_FONT_RPX,
): number {
  return visualLineCount(translationWithAuthor(translation, author), widthRpx, fontRpx)
}

/**
 * 译文区在 idle 态的 `max-height`（rpx）。
 *
 * ⚠️ 不能再写死 400rpx：译文 + 署名折出来的行数可能超过它，超出的部分会被 `overflow-hidden` 裁掉。
 *    行数估计本身留 1 行余量（中文标点避头尾等可能让实际折行多一行），让署名完整可见。
 */
export function translationBoxMaxRpx(
  translation: string | null | undefined,
  author: string | null | undefined,
  fontRpx: number,
): number {
  const text = translationWithAuthor(translation, author)
  if (!text) return 0
  const inset = Math.round(Math.max(0, fontRpx) * 0.15)
  const lines = visualLineCount(text, CONTENT_WIDTH_RPX - inset * 2, TRANSLATION_FONT_RPX)
  return Math.ceil((lines + 1) * TRANSLATION_LINE_RPX)
}

export interface ArticleFontInput {
  /** 正文（英文整句） */
  text: string
  /** 译文（空 = 不显示译文） */
  translation?: string | null
  /** 作者署名（空 = 没有署名） */
  author?: string | null
  /** `wx.getWindowInfo()` 的窗口宽 / 高（px） */
  windowWidth: number
  windowHeight: number
  /** 页面根节点让开的导航高度（px），来自 `lib/nav.ts` 的 `navPadTop()` */
  navTopPx: number
}

/**
 * 句子屏字号（rpx）—— 正文越长字号越小（旧口径），并给译文（含署名）与底部动作行 **让出高度**。
 *
 * - 没有译文时退化回旧公式：目标高度 = 屏高 × 38%；
 * - 译文 / 署名占得越多，词块区目标高度越小（字号跟着平方根缩小），下限 40 / 上限 64 不变；
 * - 行数估计多加 1 行余量（同 `translationBoxMaxRpx`），宁可字小一点，不让译文被按钮压住。
 */
export function articleFontRpx(input: ArticleFontInput): number {
  const W = Number(input.windowWidth)
  const H = Number(input.windowHeight)
  if (!(W > 0) || !(H > 0)) return 62

  const rpxPerPx = 750 / W
  const totalRpx = H * rpxPerPx
  const textWidthRpx = Math.max(120, W - 70) * rpxPerPx
  const len = Math.max(8, String(input.text ?? '').length)

  const translation = translationWithAuthor(input.translation, input.author)
  const translationLines = translation ? translationLineCount(input.translation, input.author) + 1 : 0
  const translationBlockRpx =
    translationLines > 0 ? TRANSLATION_GAP_RPX + translationLines * TRANSLATION_LINE_RPX : 0

  const contentRpx = Math.max(0, Number(input.navTopPx) || 0) * rpxPerPx
  const wordBudgetRpx =
    totalRpx -
    contentRpx -
    CONTENT_BOTTOM_RPX -
    WORD_TOP_MAX_RPX -
    META_ROW_RPX -
    translationBlockRpx
  const targetRpx = Math.max(0, Math.min(totalRpx * WORD_TARGET_RATIO, wordBudgetRpx))
  const size = Math.sqrt((targetRpx * textWidthRpx) / (len * WORD_CHAR_EM * WORD_LINE_FACTOR))
  return Math.max(FONT_MIN_RPX, Math.min(FONT_MAX_RPX, Math.round(size)))
}
