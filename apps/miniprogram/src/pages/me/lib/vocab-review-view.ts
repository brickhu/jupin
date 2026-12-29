import type { VocabReviewCard } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 复习页 / 结果页的纯展示逻辑（不碰 wx / Page，单测可直接 import）。
 */

export interface ReviewResultRow {
  index: number
  word: string
  correct: boolean
  audio: VocabReviewCard['audio']
}

/** 复习卡背面的「下次复习」——间隔（天）→ 一句人话 */
export function intervalTextOf(days: number): string {
  const n = Math.max(1, Math.floor(Number(days) || 1))
  return n + COPY.messages.common.daysLaterSuffix
}

/** 复习页顶部进度：`3 / 12` */
export function progressTextOf(index: number, total: number): string {
  const i = Math.max(0, Math.floor(Number(index) || 0))
  const t = Math.max(0, Math.floor(Number(total) || 0))
  return Math.min(i + 1, t) + ' / ' + t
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
