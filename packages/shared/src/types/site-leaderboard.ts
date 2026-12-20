/**
 * ⭐ **全站排行榜**（分类面板「全站排行榜」入口进入的公开页）—— 三张榜共用的契约。
 *
 * ⚠️ 三张榜都是**公开**数据，不依赖「我是谁」：
 *    · 连战榜：`users.streak_days` 当前天数降序；
 *    · 平均成绩榜：已确认参与记录的平均 `best_score`（一句只取最高分，不按提交次数重复计）；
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

/** 平均成绩榜一行：已确认参与记录的平均最佳成绩 */
export interface AverageLeaderboardRow extends SiteLeaderboardUser {
  /** 0–100，保留两位小数（展示时按一位小数格式化） */
  averageScore: number
  /** 参与并已确认的句子数（即平均值的分母，一句一行） */
  sentenceCount: number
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

export interface AverageLeaderboardResponse {
  items: AverageLeaderboardRow[]
  /** 有已确认成绩（至少参与过一句）的用户数 */
  total: number
}

export interface CookieLeaderboardResponse {
  items: CookieLeaderboardRow[]
  /** 当前有可用饼干（> 0）的用户数 */
  total: number
}
