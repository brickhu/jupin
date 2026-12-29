import { dayKey, dayNumber, today } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ **生词本的展示文案**（纯函数，单测在这里）——
 *    页面只负责把服务端的时间戳交给它，不在 WXML 里算日期。
 *
 * ⚠️ "今天 / 明天"按**应用时区的自然日**切（`shared/day.ts`），不是
 *    "距今 24 小时"：晚上 11 点加的 1 天间隔，用户第二天早上看到的是"今天"，
 *    不是"还有 23 小时"。
 */


/**
 * 列表右侧那行：
 * · 已到期 → `今天复习`
 * · 明天 → `明天`
 * · 更远 → `N 天后`
 *
 * ⚠️ `dueAt` 恰好是"今天晚些时候"也算今天（用户只关心哪天）。
 */
export function dueTextOf(dueAt: number, now: number = Date.now()): string {
  if (!Number.isFinite(dueAt)) return ''
  if (dueAt <= now) return COPY.messages.common.reviewToday
  const dueDay = dayNumber(dayKey(new Date(dueAt)))
  const today_ = dayNumber(today(new Date(now)))
  const days = dueDay - today_
  if (days <= 0) return COPY.messages.common.reviewToday
  if (days === 1) return COPY.messages.pages.meLibVocabView.dueTextOf
  return days + COPY.messages.common.daysLaterSuffix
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

/** 生词本页的按钮文案：有到期词就复习，没有就给"随便复习"的兜底 */
export function reviewButtonText(dueCount: number, total: number): string {
  const due = Math.max(0, Math.floor(Number(dueCount) || 0))
  const all = Math.max(0, Math.floor(Number(total) || 0))
  if (due > 0) return COPY.messages.pages.meLibVocabView.reviewButtonText + Math.min(due, 20) + COPY.messages.pages.meLibVocabView.reviewButtonText2
  if (all > 0) return COPY.messages.pages.meLibVocabView.reviewButtonText3
  return COPY.messages.pages.meLibVocabView.reviewButtonText4
}

/** 复习结束的一句总结：`12 个词 · 答对 9 个 · +18 🍪` */
export function summaryLineOf(total: number, correct: number, earned: number): string {
  const t = Math.max(0, Math.floor(Number(total) || 0))
  const c = Math.max(0, Math.floor(Number(correct) || 0))
  const e = Math.max(0, Math.floor(Number(earned) || 0))
  return t + COPY.messages.pages.meLibVocabView.summaryLineOf + c + COPY.messages.common.countSuffix + (e > 0 ? ' · +' + e + ' 🍪' : '')
}

/** 复习页"今天没有到期的词"的说明（0 到期时才用） */
export function emptyDueText(total: number): string {
  return total > 0
    ? COPY.messages.pages.meLibVocabView.emptyDueText
    : COPY.messages.common.vocabEmptyHint
}

