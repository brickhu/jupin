import { addDays, dayNumber, today as dayOf } from '@jushuo/shared'
import type { StreakRecordDay, StreakRecordResponse } from '@jushuo/shared'

import { readRepairPlans } from './repair'
import { readStreakView } from './streak'
import { readCoveredDays } from './streak-days'

/**
 * ⭐ 「连战记录」—— 一个月的日历：连战日 / 修复日 / 可修复的漏读日，
 * 以及从当前连战向前回溯得到的整段修复方案（prd §7.8）。
 *
 * ⚠️ 数据来源：
 *    · 连战日 = 已确认的朗读（`countedAsRecord`）+ 补签补回的天（streak_filled_days）；
 *    · 修复日 = 整段修复补回的天（streak_filled_days.kind='repair'）；
 *    · 漏读日（可点）= 落在某个修复方案 dates 里的那些天 —— 点它选中整段遗漏；
 *    · 修复方案 = 共享纯函数 repairPlansOf 基于当前连战与覆盖日现算。
 *    ⚠️ 修复补回的天必须落库（`streak_filled_days`），否则日历与下一次修复方案
 *       会和真实连战漂移；除此之外不存「日历行」，日历仍从记录现算。
 */

/** 校验 'YYYY-MM'，非法返回 null */
export function parseMonth(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}$/.test(raw)) return null
  const month = Number(raw.slice(5, 7))
  return month >= 1 && month <= 12 ? raw : null
}

/** 这个月有多少天 —— 用「下个月 1 号减 1 天」算，闰年自动对 */
export function daysInMonthOf(month: string): number {
  const first = month + '-01'
  const nextMonthFirst = addDays(first, 32).slice(0, 7) + '-01'
  return dayNumber(nextMonthFirst) - dayNumber(first)
}

/** 'YYYY-MM-DD' 是周几（0 = 周日）。⚠️ 1970-01-01 是周四，所以补 4 */
export function weekdayOf(day: string): number {
  return (dayNumber(day) + 4) % 7
}

export async function readStreakRecord(
  userId: number,
  monthInput?: string,
): Promise<StreakRecordResponse> {
  const today = dayOf()
  const month = parseMonth(monthInput) ?? today.slice(0, 7)
  const firstDay = month + '-01'
  const daysInMonth = daysInMonthOf(month)
  const nextMonthFirst = addDays(firstDay, 32).slice(0, 7) + '-01'

  const [covered, plans, streak] = await Promise.all([
    readCoveredDays(userId, { from: firstDay, to: nextMonthFirst }),
    readRepairPlans(userId),
    readStreakView(userId, today),
  ])

  const days: StreakRecordDay[] = []
  const present = new Set<string>()
  for (const day of covered) {
    if (day.date < firstDay || day.date >= nextMonthFirst) continue
    days.push({ date: day.date, kind: day.kind === 'repair' ? 'repaired' : 'read' })
    present.add(day.date)
  }
  const missedDates = new Set(plans.flatMap((p) => p.dates))
  for (const date of missedDates) {
    if (date < firstDay || date >= nextMonthFirst || present.has(date)) continue
    days.push({ date, kind: 'missed' })
  }
  days.sort((a, b) => a.date.localeCompare(b.date))

  return {
    month,
    firstDay,
    daysInMonth,
    weekdayOfFirst: weekdayOf(firstDay),
    today,
    streakDays: streak.streakDays,
    streakBest: streak.streakBest,
    days,
    repairPlans: plans,
    makeup: streak.makeup,
  }
}
