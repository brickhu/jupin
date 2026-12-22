/**
 * ⭐ **总分四档的唯一映射**：分数 → bad / low / normal / high → `text-score-*`。
 *
 * 判据仍然在 `@jushuo/shared` 的 `wordLevel`（<40 / 40–59 / 60–84 / ≥85），
 * 这里只负责把 perfect/partial/ok/bad 翻成主题里的 score 四档。
 * ⚠️ 只用于**总分**（分数卡 / 分数环 / 分享卡总分）；逐词用 `word-colors.ts` 的 0–90 十档。
 *
 * ⚠️ 类名必须是**字面量**（下面的 map），UnoCSS 构建期才扫得到；
 *    不要在 WXML/TS 里拼 'text-score-' + level。
 */
import { wordLevel } from '@jushuo/shared'

export type ScoreLevel = 'bad' | 'low' | 'normal' | 'high'

/** 分数 → 主题四档；NaN/无穷按 bad 处理（与 wordLevel 一致） */
export function scoreLevelOf(score: number): ScoreLevel {
  const level = wordLevel(score)
  if (level === 'perfect') return 'high'
  if (level === 'partial') return 'low'
  if (level === 'bad') return 'bad'
  return 'normal'
}

const SCORE_CLASS: Record<ScoreLevel, string> = {
  bad: 'text-score-bad',
  low: 'text-score-low',
  normal: 'text-score-normal',
  high: 'text-score-high',
}

/** 格式化后的总分（'98.7' / '—'）→ 颜色类；空/非数字 → ''（继承当前色） */
export function scoreClassOf(score: number | string): string {
  const text = String(score ?? '').trim()
  if (!text) return ''
  const n = typeof score === 'number' ? score : Number(text)
  if (!Number.isFinite(n)) return ''
  return SCORE_CLASS[scoreLevelOf(n)]
}
