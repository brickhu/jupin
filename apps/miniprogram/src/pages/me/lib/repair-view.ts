import { addDays } from '@jushuo/shared'
import type { RepairPlan } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 整段修复页 / 快速修复卡片的展示逻辑（纯函数）。
 * ⚠️ 修复没有单日选项：日期一律按整段方案传入，不能在这里拆成单天。
 */

export function monthDayText(date: string): string {
  const [, m, d] = date.split('-')
  return Number(m) + COPY.messages.common.month + Number(d) + COPY.messages.common.day
}

/**
 * 把方案日期整理成日期块文案：
 *   · 两天及以内：逐日列出（12月18日、12月19日）
 *   · 多天：连续日期合并成区间（11月25日–27日、12月18日–19日）
 */
export function repairDateGroupsOf(dates: string[]): string[] {
  const sorted = [...new Set(dates)].sort()
  if (sorted.length === 0) return []
  if (sorted.length <= 2) return sorted.map((d) => monthDayText(d))

  const groups: { start: string; end: string }[] = []
  for (const d of sorted) {
    const last = groups[groups.length - 1]
    if (last && addDays(last.end, 1) === d) last.end = d
    else groups.push({ start: d, end: d })
  }
  return groups.map((g) => {
    const start = monthDayText(g.start)
    if (g.start === g.end) return start
    if (g.start.slice(0, 7) === g.end.slice(0, 7)) {
      return start + '–' + Number(g.end.slice(8, 10)) + COPY.messages.common.day
    }
    return start + '–' + monthDayText(g.end)
  })
}

/** 方案卡片上的日期摘要：「12月18日、12月19日 · 2 天」 / 「… · 共 5 天」 */
export function repairPlanDatesTextOf(plan: RepairPlan): string {
  const prefix = plan.days > 2 ? COPY.messages.pages.meLibRepairView.repairPlanDatesTextOf : ''
  return repairDateGroupsOf(plan.dates).join('、') + ' · ' + prefix + plan.days + COPY.messages.common.daySuffix
}

/** 规范化日期参数（去重、排序） */
export function normalizeDates(dates: string[]): string[] {
  return [...new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()
}

export function repairPlanKeyOf(dates: string[]): string {
  return normalizeDates(dates).join(',')
}

/** 在服务端下发的方案里找到 dates 对应的那一档；找不到返回 null（过期/非法） */
export function findRepairPlan(plans: RepairPlan[], dates: string[]): RepairPlan | null {
  const key = repairPlanKeyOf(dates)
  if (!key) return null
  return plans.find((p) => repairPlanKeyOf(p.dates) === key) ?? null
}

/** 从 `?dates=2026-12-18,2026-12-19` 解析出日期数组 */
export function parseRepairDatesParam(raw: string | undefined): string[] {
  if (!raw) return []
  return normalizeDates(decodeURIComponent(raw).split(','))
}

export function repairFailureTextOf(reason?: string, shortfall = 0): string {
  switch (reason) {
    case 'not-enough-cookies':
      return COPY.messages.common.cookiesShortBy + shortfall + COPY.messages.pages.meLibRepairView.repairFailureTextOf
    case 'invalid-plan':
      return COPY.messages.common.repairPlanExpired
    default:
      return COPY.messages.pages.meLibRepairView.repairFailureTextOf2
  }
}
