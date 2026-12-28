import { and, eq, gte, lt } from 'drizzle-orm'
import { dayKey, dayStartUtc } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { streakFilledDays, submissions } from '../db/schema'
import { countedAsRecord } from './record-rule'

/**
 * ⭐ **连战覆盖日**的查询 —— 已确认的朗读日 + 补签 / 修复补回的天。
 *
 * ⚠️ 这是「哪天算读过」的唯一口径：
 *    · 朗读：`submissions.status = 'scored' 且 confirmed_at 非空`（与 `recordRead` 的
 *      触发点一致 —— 视为已读的是确认过的成绩，不是未确认的分数）；
 *    · 补签/修复：`streak_filled_days`（由 services/streak.ts 的 recordFilledDays 写）。
 *   日历、整段修复方案都读这一份，别再各自拼条件。
 */
export interface CoveredDay {
  date: string
  /** read = 确认朗读日；makeup = 补签补回；repair = 整段修复补回 */
  kind: 'read' | 'makeup' | 'repair'
}

export async function readCoveredDays(
  userId: number,
  range?: { from: string; to: string },
  ex: Executor = db,
): Promise<CoveredDay[]> {
  const map = new Map<string, CoveredDay['kind']>()

  const subWhere = [eq(submissions.userId, userId), eq(submissions.status, 'scored'), countedAsRecord()]
  if (range) {
    /**
     * ⚠️ 用 dayStartUtc 圈北京时间自然日：库里是 UTC，直接按字符串比会差 8 小时
     *    （与 services/streak-record.ts 原来的注释一致）。
     */
    subWhere.push(gte(submissions.createdAt, dayStartUtc(range.from)))
    subWhere.push(lt(submissions.createdAt, dayStartUtc(range.to)))
  }
  const rows = await ex
    .select({ createdAt: submissions.createdAt })
    .from(submissions)
    .where(and(...subWhere))
  for (const r of rows) map.set(dayKey(r.createdAt), 'read')

  const fillWhere = [eq(streakFilledDays.userId, userId)]
  if (range) {
    fillWhere.push(gte(streakFilledDays.date, range.from))
    fillWhere.push(lt(streakFilledDays.date, range.to))
  }
  const fills = await ex
    .select({ date: streakFilledDays.date, kind: streakFilledDays.kind })
    .from(streakFilledDays)
    .where(and(...fillWhere))
  for (const f of fills) {
    // 同一天同时有朗读与填充（理论上不会）时以 repair 的标记优先，方便日历显示修复日
    if (f.kind === 'repair') map.set(f.date, 'repair')
    else if (!map.has(f.date)) map.set(f.date, 'makeup')
  }

  return [...map.entries()]
    .map(([date, kind]) => ({ date, kind }))
    .sort((a, b) => a.date.localeCompare(b.date))
}
