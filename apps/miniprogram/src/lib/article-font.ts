import { wordCountOf } from '@jushuo/shared'

/**
 * 句子屏（首页 `<player>`）的**字号 × 高度预算** —— 纯函数，可单测。
 *
 * 词块区的字号不再只看正文长度：整屏除词块之外还要放译文、译文尾部的作者署名
 * （独立 `inline-block`：同一行放不下就整体折到下一行）、底部动作行
 * （头像人数 + 收藏 / 分享 / 详情），以及按钮容器上方的留白（`pb-[260rpx]`）。
 * 字号太大或译文太长时，译文 / 署名会被挤进按钮容器甚至被屏幕裁掉 ——
 * 所以这里把词块区的目标高度先减掉其它部分，再用原来的平方根估算法算字号。
 *
 * 布局常量与 `components/player/player.wxml` 对齐：
 *   · 内容左右 padding 56rpx、底部 padding 260rpx；
 *   · 译文 text-sm（28rpx）行高 1.6 → 44.8rpx；上距 40rpx；缩进取字号最大时的 12rpx（80×0.15）算宽；
 *   · 署名 `— name` 是 inline-block，与译文之间 `ml-[0.35em]`；
 *   · 底部动作行 = 上距 24rpx + 高 64rpx（size sm = spacing-xl）。
 * 这些值大了就少给词块一点高度（安全），不要反过来让译文被裁。
 */
const CONTENT_WIDTH_RPX = 750 - 56 * 2
/** 译文左右缩进取字号 80rpx 时的值（round(80 × 0.15) = 12rpx） */
const TRANSLATION_INSET_MAX_RPX = 12
/** `<text class="text-sm leading-[1.6]">`：28rpx × 1.6 */
const TRANSLATION_FONT_RPX = 28
const TRANSLATION_LINE_RPX = TRANSLATION_FONT_RPX * 1.6
/** 译文区上方的 `mt-5` */
const TRANSLATION_GAP_RPX = 40
/** 内容容器的 `pb-[260rpx]`（按钮容器占位 + 上方留白） */
const CONTENT_BOTTOM_RPX = 260
/** 词块区上方 padding 的最大值：round(80 × 0.8) */
const WORD_TOP_MAX_RPX = 64
/** 译文下方一行：上距 24rpx + 头像 / 动作按钮行高 64rpx */
const META_ROW_RPX = 24 + 64
/** 没有其它内容时，词块区的目标高度：屏高的 38%（沿用旧口径） */
const WORD_TARGET_RATIO = 0.38
/** 旧字号估算用的平均字宽（em）与行高系数 */
const WORD_CHAR_EM = 0.5
const WORD_LINE_FACTOR = 1.35
/** 署名 inline-block 与译文之间的 `ml-[0.35em]`（按 em 折成行宽单位） */
const AUTHOR_GAP_EM = 0.35

const FONT_MIN_RPX = 32
/** ≤5 个单词的句子字号上限 */
const FONT_MAX_RPX = 80
/** 超过 5 个单词的句子字号上限 */
const FONT_MAX_WORDS_RPX = 64

/** 一个字符的大致占位宽（em）：全角 1em；英文 / 数字 / 常见标点 0.6em；空格 0.3em */
function charEm(ch: string): number {
  if (ch === ' ') return 0.3
  const code = ch.codePointAt(0) ?? 0
  if (code >= 0x2e80) return 1
  return 0.6
}

function unitsOf(text: string): number {
  let units = 0
  for (const ch of text) units += charEm(ch)
  return units
}

interface WrapInfo {
  lines: number
  /** 最后一行已用的宽度（em 单位）—— 判断署名 inline-block 能不能跟它同行 */
  lastUnits: number
}

/** 按「字符占位宽 / 行宽」贪心折行；空串 = 0 行 */
function wrapInfo(text: string, maxUnits: number): WrapInfo {
  if (!text) return { lines: 0, lastUnits: 0 }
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
  return { lines, lastUnits: used }
}

/** 一段文本按字号折行后的行数（空串 = 0 行） */
export function visualLineCount(text: string, widthRpx: number, fontRpx: number): number {
  return wrapInfo(text, Math.max(1, widthRpx / Math.max(1, fontRpx))).lines
}

/**
 * 译文 + 尾部作者的估算行数。
 *
 * ⭐ 作者是独立 inline-block（`— name` + 左侧 `ml-[0.35em]`）：
 *   · 译文最后一行还剩得下整块署名 ⇒ 与译文同行，行数不增加；
 *   · 放不下 ⇒ 整块折到下一行（不是把破折号 / 名字拆开）；名字比整行还长时，块内再折行。
 */
export function translationLineCount(
  translation: string | null | undefined,
  author: string | null | undefined,
  widthRpx: number = CONTENT_WIDTH_RPX - TRANSLATION_INSET_MAX_RPX * 2,
  fontRpx: number = TRANSLATION_FONT_RPX,
): number {
  const text = String(translation ?? '').trim()
  if (!text) return 0
  const maxUnits = Math.max(1, widthRpx / Math.max(1, fontRpx))
  const wrapped = wrapInfo(text, maxUnits)
  const name = String(author ?? '').trim()
  if (!name) return wrapped.lines

  const blockUnits = unitsOf('— ' + name)
  if (blockUnits <= maxUnits && wrapped.lastUnits + AUTHOR_GAP_EM + blockUnits <= maxUnits + 1e-6) {
    return wrapped.lines
  }
  return wrapped.lines + Math.max(1, Math.ceil(blockUnits / maxUnits))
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
  const text = String(translation ?? '').trim()
  if (!text) return 0
  const inset = Math.round(Math.max(0, fontRpx) * 0.15)
  const lines = translationLineCount(translation, author, CONTENT_WIDTH_RPX - inset * 2)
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
 * - 译文 / 署名占得越多，词块区目标高度越小（字号跟着平方根缩小），下限 32 不变；
 * - 上限按单词数分档：≤5 个单词为 80rpx，超过 5 个单词为 64rpx（避免多词句子过大）；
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

  const hasTranslation = String(input.translation ?? '').trim() !== ''
  const translationLines = hasTranslation ? translationLineCount(input.translation, input.author) + 1 : 0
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
  const maxRpx = wordCountOf(String(input.text ?? '')) > 5 ? FONT_MAX_WORDS_RPX : FONT_MAX_RPX
  return Math.max(FONT_MIN_RPX, Math.min(maxRpx, Math.round(size)))
}
