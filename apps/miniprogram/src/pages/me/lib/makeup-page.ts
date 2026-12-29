import { addDays } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 补签页的展示逻辑（纯函数）—— 日期轴与失败原因的判定都在这里（文案取自 `copy/zh-CN.ts`），WXML 只画。
 */

export interface MakeupTimelineCell {
  date: string
  /** '12月24日' */
  dateText: string
  /** 日号，显示在圆圈里 */
  day: string
  label: string
  kind: 'read' | 'gap' | 'today'
}

/** 'YYYY-MM-DD' → 'M月D日'（不碰 Date，避免本地时区偏移） */
export function monthDayText(date: string): string {
  const [, m, d] = date.split('-')
  return Number(m) + COPY.messages.common.month + Number(d) + COPY.messages.common.day
}

/**
 * 补签最近一次断档的日期轴：上次已读 → 每个要补的缺口日 → 今天待读。
 * @param gapDates 服务端下发的缺口日期（升序，连续）
 */
export function makeupTimelineOf(gapDates: string[]): {
  cells: MakeupTimelineCell[]
  lastReadText: string
} {
  const sorted = [...new Set(gapDates)].sort()
  if (sorted.length === 0) return { cells: [], lastReadText: '' }

  const lastReadDate = addDays(sorted[0] as string, -1)
  const todayDate = addDays(sorted[sorted.length - 1] as string, 1)
  const cellOf = (date: string, label: string, kind: MakeupTimelineCell['kind']): MakeupTimelineCell => ({
    date,
    dateText: monthDayText(date),
    day: String(Number(date.slice(8, 10))),
    label,
    kind,
  })

  const cells: MakeupTimelineCell[] = [
    cellOf(lastReadDate, COPY.messages.pages.meLibMakeupPage.makeupTimelineOf, 'read'),
    ...sorted.map((d) => cellOf(d, COPY.messages.common.makeup, 'gap')),
    cellOf(todayDate, COPY.messages.pages.meLibMakeupPage.makeupTimelineOf2, 'today'),
  ]
  return { cells, lastReadText: monthDayText(lastReadDate) }
}

/** 补签接口失败时的用户文案（不出现"失败"以外的实现词） */
export function makeupFailureTextOf(reason?: string, shortfall = 0): string {
  switch (reason) {
    case 'already-read-today':
      return COPY.messages.pages.meLibMakeupPage.makeupFailureTextOf
    case 'no-gap':
      return COPY.messages.pages.meLibMakeupPage.makeupFailureTextOf2
    case 'too-long':
      return COPY.messages.pages.meLibMakeupPage.makeupFailureTextOf3
    case 'not-enough-cookies':
      return COPY.messages.common.cookiesShortBy + shortfall + COPY.messages.pages.meLibMakeupPage.makeupFailureTextOf4
    default:
      return COPY.messages.pages.meLibMakeupPage.makeupFailureTextOf5
  }
}

/** 进补签页时补签资格已失效的说明 */
export function makeupUnavailableTextOf(reason?: string): string {
  switch (reason) {
    case 'already-read-today':
      return COPY.messages.pages.meLibMakeupPage.makeupUnavailableTextOf
    case 'too-long':
      return COPY.messages.pages.meLibMakeupPage.makeupUnavailableTextOf2
    case 'no-gap':
    default:
      return COPY.messages.pages.meLibMakeupPage.makeupUnavailableTextOf3
  }
}
