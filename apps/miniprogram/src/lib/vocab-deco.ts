/**
 * ⭐ 生词本首页的**装饰性词块背景**（用户 2026-12-14 定）：
 *   · 从用户生词本随机取 10–20 个词（不够就循环补足）；
 *   · 4 行错位排列，每行横向循环滚动（复制一份做无缝 loop）；
 *   · 每个词块随机颜色、10–20% 透明度、scale 0.8–2.5（基准 24rpx）；
 *   · 每个词块有**缩放后的占位槽**（width/height = base × scale），flex 按占位槽排，不叠加；
 *   · 只做视觉，不参与点击（页面层 pointer-events-none）。
 * 纯函数，页面只把生词传进来；random 可注入，单测可复现。
 */

export interface DecoWord {
  text: string
  /** CSS 变量色（不在 TS 里拼 slash 透明度类） */
  color: string
  /** 0.10–0.20 */
  opacity: number
  /** 0.8–2.5，作用在词块上（scale） */
  scale: number
  /** 缩放后的占位尺寸（rpx）—— flex 用这个排，视觉上不会和邻词重叠 */
  width: number
  height: number
  /** 词块基准尺寸（rpx），内层按它画再 scale */
  baseWidth: number
  baseHeight: number
}

export interface DecoRow {
  id: string
  /** 已经复制成两份的词块（循环滚动 -50% 无缝） */
  items: DecoWord[]
  /** 秒 */
  duration: number
  reverse: boolean
  /** 起始横向偏移（rpx） */
  offset: number
}

const ROWS = 4
/**
 * 词块随机底色：**高饱和亮色**（用户 2026-12-14 定：不要深色 / 不要主题 primary 深紫）。
 * 透明度再随机 10–20% ⇒ 视觉上是浅色底，但色相是鲜亮的。
 */
export const VOCAB_DECO_COLORS = [
  '#FF6B6B', // 珊瑚红
  '#FF9F1C', // 橙
  '#FFD166', // 明黄
  '#2EC4B6', // 青绿
  '#4D96FF', // 亮蓝
  '#C77DFF', // 亮紫
  '#FF5DA2', // 亮粉
  '#06D6A0', // 翠绿
]

function shuffled<T>(list: T[], rand: () => number): T[] {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = out[i] as T
    out[i] = out[j] as T
    out[j] = tmp
  }
  return out
}

export function buildVocabDeco(words: string[], rand: () => number = Math.random): DecoRow[] {
  const clean = (Array.isArray(words) ? words : [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean)
  if (clean.length === 0) return []

  /** 随机 10–20 个（生词不足 10 个时循环补足；不会超过 20） */
  const target = 10 + Math.min(10, Math.floor(Math.max(0, Math.min(1, rand())) * 11))
  const pool = shuffled(clean, rand)
  const chosen = Array.from({ length: target }, (_, i) => pool[i % pool.length] as string)

  const rows: DecoRow[] = []
  for (let r = 0; r < ROWS; r++) {
    const line = chosen.filter((_, i) => i % ROWS === r)
    if (line.length === 0) continue
    const one: DecoWord[] = line.map((text) => {
      const scale = 0.8 + rand() * 1.7
      const baseHeight = 44
      /** 英文词平均约 14–16rpx/字（24rpx 字号），留 32rpx 内边距，宁可多留不裁字 */
      const baseWidth = Math.max(56, text.length * 16 + 32)
      return {
        text,
        color: VOCAB_DECO_COLORS[Math.floor(rand() * VOCAB_DECO_COLORS.length) % VOCAB_DECO_COLORS.length] as string,
        opacity: 0.1 + rand() * 0.1,
        scale,
        baseWidth,
        baseHeight,
        width: Math.round(baseWidth * scale),
        height: Math.round(baseHeight * scale),
      }
    })
    rows.push({
      id: 'row-' + r,
      /** 同一属性复制两份 —— 动画移到 -50% 时与原图完全重合，看起来无缝 */
      items: one.concat(one),
      duration: 26 + Math.round(rand() * 16),
      reverse: rand() < 0.5,
      offset: Math.round(rand() * 160),
    })
  }
  return rows
}
