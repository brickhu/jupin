import type { VocabReviewCard } from '@jushuo/shared'

/**
 * ⭐ 复习页 / 结果页的纯展示逻辑（不碰 wx / Page，单测可直接 import）。
 */

export interface ReviewResultRow {
  index: number
  word: string
  correct: boolean
  audio: VocabReviewCard['audio']
}

/** 顶部进度条：每张卡一格；已答的按对错着色，当前格（未答）高亮，其余灰 */
export function progressCellsOf(
  total: number,
  results: Array<boolean | null>,
  index: number,
  phase: 'answering' | 'feedback' | 'done',
): string[] {
  return Array.from({ length: Math.max(0, total) }, (_, i) => {
    const r = results[i]
    if (r === true) return 'success'
    if (r === false) return 'error'
    if (i === index && phase !== 'done') return 'current'
    return 'pending'
  })
}
