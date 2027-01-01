import { and, asc, countDistinct, desc, eq, gte, sql } from 'drizzle-orm'
import {
  addDays,
  dayNumber,
  dayStartUtc,
  today,
  type PointsLeaderboardResponse,
  type SiteLeaderboardPeriod,
} from '@jushuo/shared'

import { db } from '../db'
import { pointLedger, submissions, users } from '../db/schema'

/**
 * ⭐ **经验排行榜（用户积分榜）** —— 日榜 / 周榜 / 月榜 / 总榜，四张公开榜共用一种行形状。
 *
 * 口径（prd §7.4a，用户 2026-12-25 定）：
 *   · 日榜 —— 北京时间**今天**（00:00 起至此刻）获得的积分之和降序；
 *   · 周榜 —— 北京时间**本周**（周一 00:00 起至此刻）获得的积分之和降序；
 *   · 月榜 —— 北京时间**本月**（1 日 00:00 起至此刻）获得的积分之和降序；
 *   · 总榜 —— 全部时间累计积分降序（= 用户当前拥有的积分总数）。
 *
 * 唯一真相是积分账本 `point_ledger`（只增不减，不存余额缓存列）：
 *   · 总榜直接 SUM 全部入账；
 *   · 日 / 周 / 月榜按「积分归属时刻」圈时间窗，与「近 7 日表现 / 积分详情」同口径：
 *     朗读归 `submissions.created_at`（确认晚几天也不挪到确认日），
 *     背单词归 `point_ledger.created_at`。
 *     ⚠️ 所以只按 ledger.created_at 圈时间窗是错的（补确认的旧朗读会被挪进本周）；
 *     LEFT JOIN 提交表时 `refType='submission'` 才连，背单词行的 submissionAt 为 NULL。
 *   · 只列 `users.status = 'normal'` 且该榜积分 > 0 的用户；并列按 `users.id` 升序兜底
 *     （先来的在前，两次请求顺序稳定）。
 *   · `total` 是满足条件的**全量人数**（不是本页条数）。
 *
 * ⚠️ 句子内的金句榜（services/leaderboard.ts）按该句最佳成绩排，与这里无关。
 * ⚠️ 积分账本只入正数（见 services/points.ts 的 grantPoints），所以「时间窗内有账本行」
 *    的 distinct 用户数就是「该榜积分 > 0」的人数，无需再 HAVING 一遍。
 */

export const DEFAULT_SITE_LEADERBOARD_LIMIT = 50
export const MAX_SITE_LEADERBOARD_LIMIT = 100

function normalizeLimit(limit: number): number {
  const n = Math.trunc(Number(limit))
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SITE_LEADERBOARD_LIMIT
  return Math.min(MAX_SITE_LEADERBOARD_LIMIT, n)
}

/** 未起名用户的展示兜底 —— 与句内排行榜（services/leaderboard.ts）一致 */
function displayNickname(nickname: string | null | undefined): string {
  return nickname ?? '挑战者'
}

/**
 * ⭐ 日榜 / 周榜 / 月榜时间窗的起点（北京时间自然日 / 自然周 / 自然月）；总榜无窗，返回 null。
 *
 * 日从**今天 00:00** 起；周从**周一 00:00** 起（用户 2026-12-25 定「周一起」）；月从 **1 日 00:00** 起。
 * ⚠️ 必须用 day.ts 的北京时间自然日工具切，不能拿服务器本地时区 / UTC 直接算边界。
 * ⚠️ 1970-01-01（dayNumber 0）是周四 ⇒ `(dayNumber + 3) % 7` 正好是「距周一的天数」。
 *    实现返回的是 [start, now] 的半开区间起点，截止时刻就是调用当下。
 */
export function pointsPeriodStart(
  period: SiteLeaderboardPeriod,
  now: Date = new Date(),
): Date | null {
  if (period === 'total') return null
  const day = today(now)
  if (period === 'day') return dayStartUtc(day)
  if (period === 'week') {
    const daysSinceMonday = (dayNumber(day) + 3) % 7
    return dayStartUtc(addDays(day, -daysSinceMonday))
  }
  return dayStartUtc(day.slice(0, 7) + '-01')
}

/** 一条账本行的「积分归属时刻」：朗读取提交时刻，背单词取入账时刻 */
const effectivePointTime = sql<Date>`COALESCE(${submissions.createdAt}, ${pointLedger.createdAt})`

export async function topPointsLeaderboard(
  period: SiteLeaderboardPeriod = 'total',
  limit: number = DEFAULT_SITE_LEADERBOARD_LIMIT,
  now: Date = new Date(),
): Promise<PointsLeaderboardResponse> {
  const start = pointsPeriodStart(period, now)
  const where = start
    ? and(eq(users.status, 'normal'), gte(effectivePointTime, start))
    : eq(users.status, 'normal')
  const points = sql<number>`SUM(${pointLedger.delta})`

  const [rows, totals] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        points,
      })
      .from(pointLedger)
      .innerJoin(users, eq(users.id, pointLedger.userId))
      .leftJoin(
        submissions,
        and(eq(pointLedger.refType, 'submission'), eq(submissions.id, pointLedger.refId)),
      )
      .where(where)
      .groupBy(users.id, users.nickname, users.avatarUrl)
      .orderBy(desc(points), asc(users.id))
      .limit(normalizeLimit(limit)),
    db
      .select({ n: countDistinct(users.id) })
      .from(pointLedger)
      .innerJoin(users, eq(users.id, pointLedger.userId))
      .leftJoin(
        submissions,
        and(eq(pointLedger.refType, 'submission'), eq(submissions.id, pointLedger.refId)),
      )
      .where(where),
  ])

  return {
    items: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.userId,
      nickname: displayNickname(row.nickname),
      avatarUrl: row.avatarUrl ?? null,
      points: Number(row.points ?? 0),
    })),
    total: Number(totals[0]?.n ?? 0),
  }
}
