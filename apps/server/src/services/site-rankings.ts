import { and, asc, count, countDistinct, desc, eq, gt, sql } from 'drizzle-orm'
import type {
  AverageLeaderboardResponse,
  CookieLeaderboardResponse,
  StreakLeaderboardResponse,
} from '@jushuo/shared'

import { db } from '../db'
import { participations, users } from '../db/schema'
import { confirmedParticipation } from './participation-filter'

/**
 * ⭐ **全站排行榜**（三张公开榜，不依赖当前查看者）。
 *
 * 口径：
 *   · 连战榜 `topStreakLeaderboard` —— `users.streak_days` 当前天数降序，只列 > 0；
 *   · 平均成绩榜 `topAverageLeaderboard` —— 已确认参与记录（`participations` 一人一句一行）
 *     的 `best_score` 求平均，只列有已确认成绩的用户；同一句反复提交只取最高分，不重复计；
 *   · 饼干榜 `topCookieLeaderboard` —— `users.cookies` 当前可用余额降序，只列 > 0
 *     （花掉饼干立刻变化，因此是「实时」数量而不是历史累计获得）。
 *
 * ⚠️ 三张榜都只列 `users.status = 'normal'`（封禁 / 删除账号不出现），
 *    并列时统一按 `users.id` 升序兜底：先来的在前，且两次请求顺序稳定。
 * ⚠️ 重复行 / 人数统计都读同一份条件；`total` 是全量满足条件的人数，不是本页条数。
 * ⚠️ 平均成绩榜必须带 `confirmedParticipation`：待确认的参与行 `best_score` 仍是 0，
 *    把它算进平均值会把还没确认的人排进榜、并拉低他的平均分。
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

export async function topAverageLeaderboard(
  limit: number = DEFAULT_SITE_LEADERBOARD_LIMIT,
): Promise<AverageLeaderboardResponse> {
  const where = and(eq(users.status, 'normal'), confirmedParticipation)
  const avgScore = sql<string>`AVG(${participations.bestScore})`
  const [rows, totals] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        averageScore: avgScore,
        sentenceCount: count(participations.articleId),
      })
      .from(participations)
      .innerJoin(users, eq(users.id, participations.userId))
      .where(where)
      .groupBy(users.id, users.nickname, users.avatarUrl)
      .orderBy(desc(avgScore), asc(users.id))
      .limit(normalizeLimit(limit)),
    db
      .select({ n: countDistinct(participations.userId) })
      .from(participations)
      .innerJoin(users, eq(users.id, participations.userId))
      .where(where),
  ])
  return {
    items: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.userId,
      nickname: displayNickname(row.nickname),
      avatarUrl: row.avatarUrl ?? null,
      // MySQL DECIMAL 读回来是字符串；统一成 number，保留两位小数
      averageScore: Math.round(Number(row.averageScore ?? 0) * 100) / 100,
      sentenceCount: Number(row.sentenceCount ?? 0),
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
