import { and, asc, count, countDistinct, desc, eq, gt } from 'drizzle-orm'
import type {
  CookieLeaderboardResponse,
  ParticipationLeaderboardResponse,
  StreakLeaderboardResponse,
} from '@jushuo/shared'

import { db } from '../db'
import { submissions, users } from '../db/schema'

/**
 * ⭐ **全站排行榜**（三张公开榜，不依赖当前查看者）。
 *
 * 口径：
 *   · 连战榜 `topStreakLeaderboard` —— `users.streak_days` 当前天数降序，只列 > 0；
 *   · 参与次数榜 `topParticipationLeaderboard` —— 按 `submissions` 中**已出分**
 *     （`status='scored'`）的提交次数降序；同一句反复读逐次计数、含待确认提交
 *     （与个人主页「挑战回合」同一口径），只列次数 > 0 的正常账号；
 *   · 饼干榜 `topCookieLeaderboard` —— `users.cookies` 当前可用余额降序，只列 > 0
 *     （花掉饼干立刻变化，因此是「实时」数量而不是历史累计获得）。
 *
 * ⚠️ 三张榜都只列 `users.status = 'normal'`（封禁 / 删除账号不出现），
 *    并列时统一按 `users.id` 升序兜底：先来的在前，且两次请求顺序稳定。
 * ⚠️ 重复行 / 人数统计都读同一份条件；`total` 是全量满足条件的人数，不是本页条数。
 * ⚠️ 参与次数榜直接数 `submissions` 的已出分行，不读 `participations.attempts` 的
 *    冗余副本 —— 出分那一刻就计入，与「提交出分即参与次数 +1」同一事实源。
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

export async function topStreakLeaderboard(
  limit: number = DEFAULT_SITE_LEADERBOARD_LIMIT,
): Promise<StreakLeaderboardResponse> {
  const where = and(eq(users.status, 'normal'), gt(users.streakDays, 0))
  const [rows, totals] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        streakDays: users.streakDays,
      })
      .from(users)
      .where(where)
      .orderBy(desc(users.streakDays), asc(users.id))
      .limit(normalizeLimit(limit)),
    db.select({ n: count() }).from(users).where(where),
  ])
  return {
    items: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.userId,
      nickname: displayNickname(row.nickname),
      avatarUrl: row.avatarUrl ?? null,
      streakDays: Number(row.streakDays ?? 0),
    })),
    total: Number(totals[0]?.n ?? 0),
  }
}

export async function topParticipationLeaderboard(
  limit: number = DEFAULT_SITE_LEADERBOARD_LIMIT,
): Promise<ParticipationLeaderboardResponse> {
  const where = and(eq(users.status, 'normal'), eq(submissions.status, 'scored'))
  const rounds = count(submissions.id)
  const [rows, totals] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        participationCount: rounds,
      })
      .from(submissions)
      .innerJoin(users, eq(users.id, submissions.userId))
      .where(where)
      .groupBy(users.id, users.nickname, users.avatarUrl)
      .orderBy(desc(rounds), asc(users.id))
      .limit(normalizeLimit(limit)),
    db
      .select({ n: countDistinct(submissions.userId) })
      .from(submissions)
      .innerJoin(users, eq(users.id, submissions.userId))
      .where(where),
  ])
  return {
    items: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.userId,
      nickname: displayNickname(row.nickname),
      avatarUrl: row.avatarUrl ?? null,
      participationCount: Number(row.participationCount ?? 0),
    })),
    total: Number(totals[0]?.n ?? 0),
  }
}

export async function topCookieLeaderboard(
  limit: number = DEFAULT_SITE_LEADERBOARD_LIMIT,
): Promise<CookieLeaderboardResponse> {
  const where = and(eq(users.status, 'normal'), gt(users.cookies, 0))
  const [rows, totals] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        cookies: users.cookies,
      })
      .from(users)
      .where(where)
      .orderBy(desc(users.cookies), asc(users.id))
      .limit(normalizeLimit(limit)),
    db.select({ n: count() }).from(users).where(where),
  ])
  return {
    items: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.userId,
      nickname: displayNickname(row.nickname),
      avatarUrl: row.avatarUrl ?? null,
      cookies: Number(row.cookies ?? 0),
    })),
    total: Number(totals[0]?.n ?? 0),
  }
}
