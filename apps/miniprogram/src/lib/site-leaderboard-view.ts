import type { PointsLeaderboardRow, SiteLeaderboardPeriod } from '@jushuo/shared'

export type { SiteLeaderboardPeriod } from '@jushuo/shared'

/**
 * ⭐ **全站排行榜（用户积分榜）的纯视图映射**（不取数、不调 wx API，可直接单测）。
 *
 * 三张榜（周榜 / 月榜 / 总榜）共用一种行视图（名次 / 头像 / 昵称 / 积分值）：
 *   · 周榜 → 北京时间本周（周一 00:00 起）获得的积分之和
 *   · 月榜 → 北京时间本月（1 日 00:00 起）获得的积分之和
 *   · 总榜 → 全部时间累计积分（= 用户当前拥有的积分总数）
 * 口径以服务端为准（prd §7.4a）；端侧只负责展示。
 */

export interface SiteLeaderboardTab {
  key: SiteLeaderboardPeriod
  label: string
  /** 当前榜的口径提示（页面顶部小字） */
  hintText: string
  /** 该榜无人时的空态文案 */
  emptyText: string
}

/** 顶部三个可切换榜单：周榜 / 月榜 / 总榜（顺序即用户定的顺序） */
export const SITE_LEADERBOARD_TABS: SiteLeaderboardTab[] = [
  {
    key: 'week',
    label: '周榜',
    hintText: '按本周（周一 00:00 起）获得的积分排序',
    emptyText: '本周还没有人获得积分',
  },
  {
    key: 'month',
    label: '月榜',
    hintText: '按本月（1 日 00:00 起）获得的积分排序',
    emptyText: '本月还没有人获得积分',
  },
  {
    key: 'total',
    label: '总榜',
    hintText: '按全部时间累计的积分排序',
    emptyText: '还没有人获得积分',
  },
]

export interface SiteLeaderboardRowView {
  rank: number
  userId: number
  nickname: string
  /** 已换址的头像地址（attachAvatarSrc 产物；空串会被 <image> 拒绝，仍保留兜底顺序） */
  avatar: string
  valueText: string
}

export function pointsLeaderboardRows(
  rows: Array<PointsLeaderboardRow & { avatarSrc: string }>,
): SiteLeaderboardRowView[] {
  return rows.map((row) => ({
    rank: Number(row.rank) || 0,
    userId: Number(row.userId) || 0,
    nickname: row.nickname || '挑战者',
    avatar: row.avatarSrc || '',
    valueText: `${Number(row.points) || 0} 积分`,
  }))
}
