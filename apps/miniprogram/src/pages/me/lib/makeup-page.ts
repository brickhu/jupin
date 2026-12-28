import { addDays } from '@jushuo/shared'

/**
 * ⭐ 补签页的展示逻辑（纯函数）—— 日期轴与失败原因文案都收在这里，WXML 只画。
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
  return Number(m) + '月' + Number(d) + '日'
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
    cellOf(lastReadDate, '已读', 'read'),
    ...sorted.map((d) => cellOf(d, '补签', 'gap')),
    cellOf(todayDate, '今天待读', 'today'),
  ]
  return { cells, lastReadText: monthDayText(lastReadDate) }
}

/** 补签接口失败时的用户文案（不出现"失败"以外的实现词） */
export function makeupFailureTextOf(reason?: string, shortfall = 0): string {
  switch (reason) {
    case 'already-read-today':
      return '今天已经读过了 —— 补签要在读之前做'
    case 'no-gap':
      return '现在没有断档，不用补'
    case 'too-long':
      return '断太久了，接不上 —— 从今天重新开始吧'
    case 'not-enough-cookies':
      return '饼干还差 ' + shortfall + '，去获取饼干后再补签'
    default:
      return '现在补不了'
  }
}

/** 进补签页时补签资格已失效的说明 */
export function makeupUnavailableTextOf(reason?: string): string {
  switch (reason) {
    case 'already-read-today':
      return '今天已经读过了，补签要在读之前做'
    case 'too-long':
      return '断档超过 3 天，只能从今天重新开始'
    case 'no-gap':
    default:
      return '当前没有断档，无需补签'
  }
}
