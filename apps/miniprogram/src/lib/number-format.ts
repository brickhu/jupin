/**
 * ⭐ 展示层数字格式：饼干余额 / 连战天数。
 *
 * · 饼干：<1000 原样；1.1k / 100k / 1m；≥10 个单位值后不再带小数。
 * · 连战：>365 天折成「N年M天」，整年省略 0 天。
 *
 * ⚠️ 只做展示；存储、比较、接口仍用原始整数。
 */

/** 1000 → 1k，1100 → 1.1k，100000 → 100k，1000000 → 1m */
import { COPY } from '../copy/zh-CN'
export function compactNumber(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  if (n < 1000) return String(n)

  const units = [
    { size: 1_000_000_000, suffix: 'b' },
    { size: 1_000_000, suffix: 'm' },
    { size: 1_000, suffix: 'k' },
  ] as const
  const unit = units.find((u) => n >= u.size) ?? units[2]
  const scaled = n / unit.size
  /** <10 保留一位小数（1.1k）；≥10 直接取整（100k） */
  const text = scaled < 10 ? scaled.toFixed(1).replace(/\.0$/, '') : String(Math.floor(scaled))
  return text + unit.suffix
}

/** 365 → 365天；366 → 1年1天；730 → 2年 */
export function streakDaysText(value: number): string {
  const days = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  if (days <= 365) return days + COPY.messages.common.daysUnit
  const years = Math.floor(days / 365)
  const rest = days % 365
  return rest === 0 ? years + COPY.messages.common.year : years + COPY.messages.common.year + rest + COPY.messages.common.daysUnit
}

/** 金额 / 数量带千分位：1000 → 1,000（补签 / 修复结算用） */
export function groupedNumber(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
