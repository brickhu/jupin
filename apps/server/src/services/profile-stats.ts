import { and, eq, gte, lt } from 'drizzle-orm'
import {
  addDays,
  CEFR_LEVELS,
  dayKey,
  dayStartUtc,
  today as todayKey,
  type ArticleLevel,
  type ProfileLevelStat,
} from '@jushuo/shared'

import { db } from '../db'
import { articles, participations, pointLedger, submissions } from '../db/schema'
import { confirmedParticipation } from './participation-filter'

/**
 * ⭐ 个人主页「近 7 日表现」的每日积分（prd §7.10）。
 *
 * 以北京时间自然日切天，返回 7 个值（旧 → 新，最后一个是今天）。
 * ⚠️ 积分归属日与「积分详情」同口径：朗读归**提交时刻** `submissions.created_at`
 *    （确认晚几天也不会挪到确认日），背单词归 `point_ledger.created_at`。
 * ⚠️ 先按 ledger.created_at >= 7 天前圈候选：朗读的 submission 时间 ≤ ledger 时间，
 *    所以 7 天窗口内「今天才确认的旧朗读」仍会被取到；再用 achievedAt 分桶，
 *    不在 7 天里的就自然丢掉。不是直接拿 ledger.created_at 分天。
 */
export function lastSevenDays(refDay: string = todayKey()): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(refDay, i - 6))
}

export interface WeeklyPointRow {
  delta: number
  ledgerAt: Date
  submissionAt: Date | null
}

export function buildWeeklyPoints(
  rows: WeeklyPointRow[],
  days: string[] = lastSevenDays(),
): number[] {
  const index = new Map(days.map((d, i) => [d, i]))
  const out = days.map(() => 0)
  for (const row of rows) {
    const at = row.submissionAt ?? row.ledgerAt
    const i = index.get(dayKey(at))
    if (i !== undefined) out[i]! += Number(row.delta)
  }
  return out
}

export async function readWeeklyPoints(
  userId: number,
  refDay: string = todayKey(),
): Promise<number[]> {
  const days = lastSevenDays(refDay)
  const start = dayStartUtc(days[0]!)
  const end = dayStartUtc(addDays(refDay, 1))
  const rows = await db
    .select({
      delta: pointLedger.delta,
      ledgerAt: pointLedger.createdAt,
      submissionAt: submissions.createdAt,
    })
    .from(pointLedger)
    .leftJoin(
      submissions,
      and(eq(pointLedger.refType, 'submission'), eq(submissions.id, pointLedger.refId)),
    )
    .where(
      and(
        eq(pointLedger.userId, userId),
        gte(pointLedger.createdAt, start),
        lt(pointLedger.createdAt, end),
      ),
    )

  return buildWeeklyPoints(
    rows.map((r) => ({
      delta: Number(r.delta),
      ledgerAt: r.ledgerAt,
      submissionAt: r.submissionAt ?? null,
    })),
    days,
  )
}

export interface LevelScoreRow {
  difficulty: string | null
  bestScore: string | number
}

/**
 * 把「一句一行」的已确认成绩折成 CEFR 六档的参与统计。
 * ⚠️ 分数范围取**这些句子的已确认最佳分**的 min/max —— 不是每次提交的极值；
 *    与「朗读金句数」同一个分母（已确认参与），所以各档 count 合计 = conqueredCount（只要都有难度）。
 */
export function buildLevelStats(rows: LevelScoreRow[]): ProfileLevelStat[] {
  const buckets = new Map<ArticleLevel, { count: number; min: number; max: number }>()
  for (const row of rows) {
    const level = row.difficulty as ArticleLevel | null
    if (!level || !CEFR_LEVELS.includes(level)) continue
    const score = Number(row.bestScore)
    const bucket = buckets.get(level)
    if (!bucket) buckets.set(level, { count: 1, min: score, max: score })
    else {
      bucket.count += 1
      bucket.min = Math.min(bucket.min, score)
      bucket.max = Math.max(bucket.max, score)
    }
  }
  return CEFR_LEVELS.map((level) => {
    const b = buckets.get(level)
    return b
      ? { level, count: b.count, minScore: b.min, maxScore: b.max }
      : { level, count: 0, minScore: null, maxScore: null }
  })
}

export async function readLevelStats(userId: number): Promise<ProfileLevelStat[]> {
  const rows = await db
    .select({ difficulty: articles.difficulty, bestScore: participations.bestScore })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .where(and(eq(participations.userId, userId), confirmedParticipation))
  return buildLevelStats(rows)
}
