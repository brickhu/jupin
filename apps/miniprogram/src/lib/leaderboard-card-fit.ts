/**
 * ⭐ 排行榜参与卡的**句子区自适应字号** —— 纯函数，可单测。
 *
 * 卡片高度随视口 / 所在面板变化，不能给句子区写死字号再让它滚动：
 * 按卡片内实际可用宽高，从大到小试字号；每个字号按词块估算折行，
 * 取能完整放下的最大值。宽度估算刻意略保守（宁小勿溢出）。
 */

export interface FitPart {
  lead?: string
  word?: string
  trail?: string
}

/** 短句最大字号；长句逐级缩小，保证整句在卡片内完整展示 */
export const LEADERBOARD_SENTENCE_MAX_FONT_RPX = 56
export const LEADERBOARD_SENTENCE_MIN_FONT_RPX = 20
/** 与现有排行榜卡 46rpx / 62rpx 的比例一致 */
export const LEADERBOARD_SENTENCE_LINE_FACTOR = 1.35

export function leaderboardSentenceLineHeightRpx(fontRpx: number): number {
  return Math.round(Math.max(1, fontRpx) * LEADERBOARD_SENTENCE_LINE_FACTOR)
}

/** 单个字符的估算宽度（em）—— 英文衬线体的保守上限 */
function charEm(ch: string): number {
  if (ch === ' ') return 0.3
  const code = ch.codePointAt(0) ?? 0
  if (code >= 0x2e80) return 1
  if ('ilI.,:;!|\'’()[]'.includes(ch)) return 0.34
  if ('mwMW'.includes(ch)) return 0.82
  if (ch >= 'A' && ch <= 'Z') return 0.72
  if (ch >= '0' && ch <= '9') return 0.58
  return 0.54
}

function textEm(text: string): number {
  let em = 0
  for (const ch of text) em += charEm(ch)
  return em
}

/** 一个 part 的宽度：标点 + 词 + 标点 + 词块左右各 0.14em 内边距 */
function partEm(part: FitPart): number {
  const lead = String(part?.lead ?? '')
  const word = String(part?.word ?? '')
  const trail = String(part?.trail ?? '')
  return textEm(lead) + textEm(word) + textEm(trail) + (word ? 0.28 : 0)
}

/**
 * 取能完整放进 `widthRpx × heightRpx` 的最大字号（rpx）。
 * 空内容 / 尺寸无效时回退到原来的默认字号 46（不在页面里直接崩掉）。
 */
export function fitSentenceFontRpx(
  parts: readonly FitPart[],
  widthRpx: number,
  heightRpx: number,
  gapRpx = 2,
): number {
  const W = Number(widthRpx)
  const H = Number(heightRpx)
  if (!(W > 0) || !(H > 0)) return 46
  const list = Array.isArray(parts) ? parts : []
  const blocks = list.map(partEm).filter((em) => em > 0)
  if (blocks.length === 0) return LEADERBOARD_SENTENCE_MAX_FONT_RPX

  const gap = Math.max(0, Number(gapRpx) || 0)
  for (let size = LEADERBOARD_SENTENCE_MAX_FONT_RPX; size >= LEADERBOARD_SENTENCE_MIN_FONT_RPX; size--) {
    let lines = 1
    let used = 0
    for (const em of blocks) {
      const w = em * size
      if (used <= 0) used = w
      else if (used + gap + w <= W) used += gap + w
      else {
        lines++
        used = w
      }
    }
    if (lines * leaderboardSentenceLineHeightRpx(size) <= H) return size
  }
  return LEADERBOARD_SENTENCE_MIN_FONT_RPX
}
