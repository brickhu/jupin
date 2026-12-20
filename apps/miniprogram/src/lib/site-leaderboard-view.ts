import { formatScore } from '@jushuo/shared'
import type {
  AverageLeaderboardRow,
  CookieLeaderboardRow,
  StreakLeaderboardRow,
} from '@jushuo/shared'

/**
 * ⭐ **全站排行榜的纯视图映射**（不取数、不调 wx API，可直接单测）。
 *
 * 三张榜共用一种行视图（名次 / 头像 / 昵称 / 指标值），只有指标值的单位不同：
 *   · 🔥 连战最久 → `N天`（当前连续天数）
 *   · 👍 表现最佳 → `X.X分`（已确认参与记录的平均最佳成绩，一位小数）
 *   · 🍪 饼干最多 → `N🍪`（当前可用饼干余额）
 */

export type SiteLeaderboardKind = 'streak' | 'average' | 'cookies'

export interface SiteLeaderboardTab {
  key: SiteLeaderboardKind
  emoji: string
  label: string
  /** 该榜无人时的空态文案 */
  emptyText: string
}

/** 顶部三个可切换榜单（顺序与 Figma `1569:6459` 一致） */
export const SITE_LEADERBOARD_TABS: SiteLeaderboardTab[] = [
  { key: 'streak', emoji: '🔥', label: '连战最久', emptyText: '还没有人留下连战记录' },
  { key: 'average', emoji: '👍', label: '表现最佳', emptyText: '还没有人留下平均成绩' },
  { key: 'cookies', emoji: '🍪', label: '饼干最多', emptyText: '还没有人攒下饼干' },
]

export interface SiteLeaderboardRowView {
  rank: number
  userId: number
  nickname: string
  /** 已换址的头像地址（attachAvatarSrc 产物；空串会被 <image> 拒绝，仍保留兜底顺序） */
  avatar: string
  valueText: string
}

function baseRowOf(row: {
  rank: number
  userId: number
  nickname: string | null
  avatarSrc: string
}): Omit<SiteLeaderboardRowView, 'valueText'> {
  return {
    rank: Number(row.rank) || 0,
    userId: Number(row.userId) || 0,
    nickname: row.nickname || '挑战者',
    avatar: row.avatarSrc || '',
  }
}

export function streakLeaderboardRows(
  rows: Array<StreakLeaderboardRow & { avatarSrc: string }>,
): SiteLeaderboardRowView[] {
  return rows.map((row) => ({
    ...baseRowOf(row),
    valueText: `${Number(row.streakDays) || 0}天`,
  }))
}

export function averageLeaderboardRows(
  rows: Array<AverageLeaderboardRow & { avatarSrc: string }>,
): SiteLeaderboardRowView[] {
  return rows.map((row) => ({
    ...baseRowOf(row),
    valueText: `${formatScore(Number(row.averageScore))}分`,
  }))
}

export function cookieLeaderboardRows(
  rows: Array<CookieLeaderboardRow & { avatarSrc: string }>,
): SiteLeaderboardRowView[] {
  return rows.map((row) => ({
    ...baseRowOf(row),
    valueText: `${Number(row.cookies) || 0}🍪`,
  }))
}
