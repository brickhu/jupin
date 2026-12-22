import { alignWordScores, plainWordsOf } from '@jushuo/shared'

/**
 * ⭐ **逐词分值色阶（2026-12-22 定）**：0–90 每 10 分一档、每档一个颜色。
 *
 * 取档：按**界面显示的整数词分**（四舍五入，见 word-score-detail 的 Math.round(w.score)）：
 *   0–9 → 0、10–19 → 10 … 80–89 → 80、≥90（含 100）→ 90；非有限分数不留色。
 * ⚠️ 不能用未取整的原始分取档：59.711 显示为 60，若按原分落到 50 档，同一界面的
 *    「60 分」色块与 60–69 档色就分叉（60 / 65 也会被误判成两个颜色）。
 * 色值镜像 `apps/miniprogram/uno.config.mjs` 的 `theme.colors.score[0..90]`：
 *   · 页面词块的 `bg-score-{tier}/20` 必须写在 WXML 字面量里（build 才会把 `/` 改写成 `_sl_`）；
 *   · 分享卡 Canvas 拿不到 CSS 变量，用同色的 `hex`。
 * ⚠️ 这套是**逐词**的刻度（词块 / 词级明细 / 点词提示条）；总分与维度仍用四档 `score-colors`。
 */
export const WORD_SCORE_TIERS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90] as const
export type WordScoreTier = (typeof WORD_SCORE_TIERS)[number]
export type WordToneVariant = `score-${WordScoreTier}`

export interface WordTone {
  tier: WordScoreTier
  /** `<sentence-item>` 的 variant；也是 word-speak-toast 的 tone */
  variant: WordToneVariant
  /** 词级明细大分数用的文字色 class（不透明；与 Uno 同刻度） */
  textClass: string
  /** 分享卡 Canvas 用（与 Uno 色值逐项一致） */
  hex: string
}

export const WORD_TONES: readonly WordTone[] = [
  { tier: 0, variant: 'score-0', textClass: 'text-score-0', hex: '#E40400' },
  { tier: 10, variant: 'score-10', textClass: 'text-score-10', hex: '#F44431' },
  { tier: 20, variant: 'score-20', textClass: 'text-score-20', hex: '#F17941' },
  { tier: 30, variant: 'score-30', textClass: 'text-score-30', hex: '#F3985F' },
  { tier: 40, variant: 'score-40', textClass: 'text-score-40', hex: '#F0C368' },
  { tier: 50, variant: 'score-50', textClass: 'text-score-50', hex: '#DADCC5' },
  { tier: 60, variant: 'score-60', textClass: 'text-score-60', hex: '#D6FA83' },
  { tier: 70, variant: 'score-70', textClass: 'text-score-70', hex: '#A2FA3F' },
  { tier: 80, variant: 'score-80', textClass: 'text-score-80', hex: '#75F72B' },
  { tier: 90, variant: 'score-90', textClass: 'text-score-90', hex: '#34CF00' },
]

/**
 * 显示用整数词分（与 `word-score-detail.ts` 的 `Math.round(hit.score)` 同一取整）。
 * 词块标色、点词提示条、词级明细色、分享卡色都以这个整数分取档。
 */
export function wordScoreShownOf(score: number): number {
  return Math.round(Math.max(0, Math.min(100, score)))
}

/** 显示后的整数词分 → 0..90 的十档；NaN / ±∞ ⇒ null（不铺色，不能冒充 0 分档） */
export function wordScoreTierOf(score: number): WordScoreTier | null {
  if (!Number.isFinite(score)) return null
  const shown = wordScoreShownOf(score)
  return Math.min(90, Math.floor(shown / 10) * 10) as WordScoreTier
}

/** score → 这一档的色阶（含页面 class 的 hex）；无有效分数 ⇒ null */
export function wordToneOf(score: number): WordTone | null {
  const tier = wordScoreTierOf(score)
  return tier === null ? null : (WORD_TONES.find((t) => t.tier === tier) ?? null)
}

/**
 * ⭐ 把 `renderWordColors` 产出的 variant 翻成 sentence-item 可用的值。
 * 不认识的值一律 plain（不铺色）—— 不能凭空给一个分数档位。
 */
export function wordVariantOf(variant: string): WordToneVariant | 'plain' {
  return WORD_TONES.find((t) => t.variant === variant)?.variant ?? 'plain'
}

export interface ColoredWord {
  /** 稳定的 key（同一个词可能出现多次，不能用 text 当 key） */
  i: number
  text: string
  /** 新 0–90 刻度 variant（'score-0' … 'score-90'）；空 = 没有这一词的评分 */
  variant: WordToneVariant | ''
  /** 同一档的色值（给 rich-text 下划线等直接写 inline style 的地方） */
  color: string
  /** ⭐ 这个词的音标（可选 —— 由调用方补进来，见 reading.ts） */
  ipa?: string
}

/**
 * ⭐ **给逐词上色** —— 结果弹窗、最佳战绩、排行榜、我的挑战共用这一份。
 *
 * ⚠️ 对齐走 `alignWordScores`：引擎词表可能多/少词，按位置硬套会从错位处起整句串色。
 * ⚠️ 档位只看**实际词分**（word.score，已是 v5 修正词分），不看 dp / badPhones：
 *    `wordLevel` 四档色不再用于词块；背景 class 在 sentence-item.wxml 里按 variant 字面量映射。
 */
export function renderWordColors(
  text: string,
  scored: { word?: string; score: number; dp?: string }[],
): ColoredWord[] {
  const plain = plainWordsOf(text)
  const align = alignWordScores(text, scored.map((w) => w.word ?? ''))
  return plain.map((t, i) => {
    const at = align[i]
    const w = at === null || at === undefined ? undefined : scored[at]
    const tone = w ? wordToneOf(Number(w.score)) : null
    if (!tone) return { i, text: t, variant: '', color: '' }
    return { i, text: t, variant: tone.variant, color: tone.hex }
  })
}
