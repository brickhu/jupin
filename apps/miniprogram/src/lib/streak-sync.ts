/**
 * ⭐⭐ **连战天数对齐**（用户 2026-12-07 定的口径）。
 *
 * 连战天数是**全局状态**（`store` 里那份 `userInfo.streak`，界面直接读它，比如顶栏 🔥N）。
 * 它可能落后于服务端（别的设备读了 / 服务端跨天刷新）—— 所以需要一个"对齐"动作：
 *
 * ```
 * 进入 browsing 态 → syncStreak()
 *    · 本地记的「已对齐日期」== 今天  → 直接跳过（不发请求）
 *    · 否则异步拉 /me → 对齐 store 里的全局状态
 *        └ 天数 / 今日已读 有变化 ⇒ 返回 'changed'（调用方据此弹「连续战斗 N 天」）
 *        └ 写回「已对齐日期」= 今天
 * ```
 *
 * ⚠️ **toast 是"全局状态变了"的副作用**，不是"确认战绩"的副作用 ——
 *    所以它天然不会和饼干 `+N🍪` 在同一刻触发。
 * ⚠️ 失败就失败：不写缓存日期、不改状态，下次进入 browsing 再试；
 *    连战详情页有一个**手工触发**入口（下拉刷新 / 页面上的按钮）。
 */

import { dayKey } from '@jushuo/shared'

import { refreshMe } from './join'
import { getState } from './store'

/** 本地记录「已在哪一天对齐过」的 key（只存日期字符串） */
const SYNC_DAY_KEY = 'jushuo.streak.syncDay'

export type StreakSyncResult = 'changed' | 'same' | 'skipped' | 'failed'

/** 当前全局状态里的连战快照 */
function snapshot(): { days: number; readToday: boolean } {
  const user = getState().userInfo as
    | { streak?: { streakDays?: number; readToday?: boolean } }
    | null
  return {
    days: Number(user?.streak?.streakDays ?? 0),
    readToday: !!user?.streak?.readToday,
  }
}

/**
 * 对齐一次连战状态。
 * @param force true = 忽略"今天已对齐"的缓存（连战详情页的手工入口用）
 */
export async function syncStreak(opts: { force?: boolean } = {}): Promise<StreakSyncResult> {
  const today = dayKey(new Date())
  if (!opts.force) {
    try {
      if (wx.getStorageSync(SYNC_DAY_KEY) === today) return 'skipped'
    } catch {
      /* 读不到存储就当没对齐过 */
    }
  }
  const before = snapshot()
  try {
    await refreshMe()
  } catch {
    /** ⚠️ 失败不写缓存日期：下次进入 browsing 会再试 */
    return 'failed'
  }
  const after = snapshot()
  try {
    wx.setStorageSync(SYNC_DAY_KEY, today)
  } catch {
    /* 写不进去只是下次多拉一次，不影响正确性 */
  }
  /** "有变化" = 今日已读翻成 true，或天数变了（补签 / 跨天都可能） */
  if (after.readToday !== before.readToday || after.days !== before.days) return 'changed'
  return 'same'
}

/** 仅供测试：清掉"今天已对齐"的记录 */
export function __resetStreakSyncDay(): void {
  try {
    wx.removeStorageSync(SYNC_DAY_KEY)
  } catch {
    /* ignore */
  }
}
