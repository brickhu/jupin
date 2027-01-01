/**
 * ⭐ **经验排行榜（用户积分榜）**（分类面板「经验排行榜」入口进入的公开页）——
 *    日榜 / 周榜 / 月榜 / 总榜四榜共用这一份契约。
 *
 * 口径（prd §7.4a）：
 *    · 积分来自 `point_ledger`（只增不减）：朗读确认 + 生词复习；
 *    · 日榜 = 北京时间今天 00:00 起获得的积分之和；
 *    · 周榜 = 北京时间本周（周一 00:00 起）获得的积分之和；
 *    · 月榜 = 北京时间本月（1 日 00:00 起）获得的积分之和；
 *    · 总榜 = 全部时间累计积分（= 用户当前拥有的积分总数）；
 *    · 积分归属时刻与「近 7 日表现」同口径：朗读归 submission.created_at，
 *      背单词归 point_ledger.created_at。
 * ⚠️ 只列正常账号、只列该榜积分 > 0 的用户；并列时按 userId 升序（先来的在前），
 *    名次就是结果里的顺序（1-based）。
 * ⚠️ 句子内的金句榜（§7.4）按该句最佳成绩排，与这里无关。
 */

/** 全站积分榜的四个时间窗：日榜 / 周榜 / 月榜 / 总榜 */
export type SiteLeaderboardPeriod = 'day' | 'week' | 'month' | 'total'

/** 四榜共用的行头 */
export interface SiteLeaderboardUser {
  /** 1-based 名次（按响应顺序） */
  rank: number
  userId: number
  /** 没起过名字时为「挑战者」（与句内排行榜同一口径） */
  nickname: string
  /** 云存储 fileID / 直接地址；没有头像为 null（端侧按 userId 生成 DiceBear 头像） */
  avatarUrl: string | null
}

/** 积分榜一行：该榜时间窗内获得的积分（总榜 = 全部时间累计） */
export interface PointsLeaderboardRow extends SiteLeaderboardUser {
  points: number
}

export interface PointsLeaderboardResponse {
  items: PointsLeaderboardRow[]
  /** 该榜积分 > 0 的用户数（不是本页条数） */
  total: number
}
