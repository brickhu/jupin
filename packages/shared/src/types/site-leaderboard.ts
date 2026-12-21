/**
 * ⭐ **全站排行榜**（分类面板「全站排行榜」入口进入的公开页）—— 三张榜共用的契约。
 *
 * ⚠️ 三张榜都是**公开**数据，不依赖「我是谁」：
 *    · 连战榜：`users.streak_days` 当前天数降序；
 *    · 参与次数榜：`submissions` 里已出分（`status='scored'`）的提交次数降序
 *      （同一句反复读逐次计数，含待确认；与个人主页「挑战回合」同一口径）；
 *    · 饼干榜：`users.cookies` 当前可用余额降序（花掉后立刻变化）。
 * ⚠️ 只列正常账号；并列时按 userId 升序（先来的在前），名次就是结果里的顺序（1-based）。
 */

/** 三榜共用的行头 */
export interface SiteLeaderboardUser {
  /** 1-based 名次（按响应顺序） */
  rank: number
  userId: number
  /** 没起过名字时为「挑战者」（与句内排行榜同一口径） */
  nickname: string
  /** 云存储 fileID / 直接地址；没有头像为 null（端侧按 userId 生成 DiceBear 头像） */
  avatarUrl: string | null
}

/** 连战榜一行：当前连续天数 */
export interface StreakLeaderboardRow extends SiteLeaderboardUser {
  streakDays: number
}

/** 参与次数榜一行：已出分的挑战提交次数（同一句反复读逐次计数，含待确认） */
export interface ParticipationLeaderboardRow extends SiteLeaderboardUser {
  /** 已出分提交总数（与个人主页「挑战回合」同一口径） */
  participationCount: number
}

/** 实时饼干榜一行：当前可用饼干余额 */
export interface CookieLeaderboardRow extends SiteLeaderboardUser {
  cookies: number
}

export interface StreakLeaderboardResponse {
  items: StreakLeaderboardRow[]
  /** 全部满足条件的用户数（不是本页条数） */
  total: number
}

export interface ParticipationLeaderboardResponse {
  items: ParticipationLeaderboardRow[]
  /** 至少有一次已出分提交的用户数 */
  total: number
}

export interface CookieLeaderboardResponse {
  items: CookieLeaderboardRow[]
  /** 当前有可用饼干（> 0）的用户数 */
  total: number
}
