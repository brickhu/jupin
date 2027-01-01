import type { PointsLeaderboardRow, SiteLeaderboardPeriod } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

export type { SiteLeaderboardPeriod } from '@jushuo/shared'

/**
 * ⭐ **经验排行榜（用户积分榜）的纯视图映射**（不取数、不调 wx API，可直接单测）。
 *
 * 四张榜（日榜 / 周榜 / 月榜 / 总榜）共用一种行视图（名次 / 头像 / 昵称 / 积分值）：
 *   · 日榜 → 北京时间今天（00:00 起）获得的积分之和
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

/** 顶部四个可切换榜单：日榜 / 周榜 / 月榜 / 总榜 */
export const SITE_LEADERBOARD_TABS: SiteLeaderboardTab[] = [
  {
    key: 'day',
    label: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsLabelDay,
    hintText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsHintTextDay,
    emptyText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsEmptyTextDay,
  },
  {
    key: 'week',
    label: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsLabelWeek,
    hintText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsHintTextWeek,
    emptyText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsEmptyTextWeek,
  },
  {
    key: 'month',
    label: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsLabelMonth,
    hintText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsHintTextMonth,
    emptyText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsEmptyTextMonth,
  },
  {
    key: 'total',
    label: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsLabelTotal,
    hintText: COPY.messages.pages.topplayerLibSiteLeaderboardView.siteLeaderboardTabsHintTextTotal,
    emptyText: COPY.messages.common.noPointsYet,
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
    nickname: row.nickname || COPY.messages.pages.topplayerLibSiteLeaderboardView.pointsLeaderboardRows,
    avatar: row.avatarSrc || '',
    valueText: `${Number(row.points) || 0}${COPY.messages.pages.topplayerLibSiteLeaderboardView.pointsLeaderboardRows2}`,
  }))
}
