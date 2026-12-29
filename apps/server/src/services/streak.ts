import { and, eq, inArray } from 'drizzle-orm'
import {
  ENERGY_PER_CHALLENGE,
  applyRead,
  makeupEligibilityOf,
  makeupTotalCostOf,
  today,
  type StreakState,
  type StreakView,
} from '@jushuo/shared'
import { db, type Executor } from '../db'
import { streakFilledDays, users } from '../db/schema'
import type { User } from './user'

/**
 * Streak 的**读写边界** —— 规则本身全在 `@jushuo/shared/streak.ts` 的纯函数里，
 * 这里只做「查库 → 调用纯函数 → 写回」。
 *
 * ⚠️ 刻意不在这里做任何日期计算：一旦路由/服务里出现 `new Date()` 或 `+86400000`，
 *    跨天、跨月、跨年、时钟回拨这些边界就再也单测不到了。
 *
 * ⚠️⚠️ 这个文件里**没有解冻卡** —— 断档不再自动消耗卡，
 *    ⚠️ 解冻卡已作废（2026-10）：断档改成**花饼干补签 / 整段修复**（prd §7.8），
 *    所以这里不再有"手上有几张卡"这一类字段。
 *    合并进来只会让"谁在动用户的资产"变得说不清。
 */

/** ⚠️ 导出给 services/makeup.ts 复用 —— 认 streak 状态的规则只能有一处 */
export function stateOf(user: User): StreakState {
  return {
    streakDays: user.streakDays,
    streakBest: user.streakBest,
    lastReadDate: user.lastReadDate,
  }
}

/**
 * 把库里的状态组装成客户端要的展示视图。
 *
 * ⚠️ 补签那一块也在这里算好（用 shared 的纯函数）—— 端侧**算不出来**：
 *    缺口要看 lastReadDate，而那个字段不下发。要端侧算就得把 lastReadDate
 *    也发出去，那等于把"今天算哪天"又交回给一台时钟可以被随便改的手机。
 *    ⇒ 与「readToday 由服务端判定」同一条原则。
 */
export function streakView(state: StreakState, date: string = today()): StreakView {
  const mk = makeupEligibilityOf(state, date)
  return {
    streakDays: state.streakDays,
    streakBest: state.streakBest,
    // ⭐ 「今天读没读」由**服务端的日期**判定，不信客户端时钟。
    //    手机时间可以随便改；让本地判断只会出现「本地显示已打卡、服务端不认」。
    readToday: state.lastReadDate === date,
    makeup: {
      ok: mk.ok,
      gapDays: mk.gapDays,
      cost: mk.cost,
      totalCost: makeupTotalCostOf(mk.gapDays),
      gapDates: mk.gapDates,
      // ⚠️ 只有补不了的时候才带 reason —— ok 时带上去会让端侧多一个要判的分支
      ...(mk.ok ? {} : { reason: mk.reason }),
    },
  }
}

/** 直接读库并组装视图（用于 /me、/schedules 这类只读场景） */
export async function readStreakView(
  userId: number,
  date: string = today(),
  database: Executor = db,
): Promise<StreakView> {
  const [row] = await Promise.all([database.select().from(users).where(eq(users.id, userId)).limit(1)])
  /**
   * ⚠️⚠️ 兜底条件必须看 **row[0]**，不能看 row —— 查不到时拿到的是**空数组**，
   *    而空数组是真值，写 `row ? ...` 这条兜底永远不会生效（会直接崩）。
   *    公开页面把它踩出来了：匿名（userId 0）时确实没有这一行。
   * ⚠️ 匿名不是错误：**userId 0 = 匿名**，所有「我的」数据一律为零值。
   */
  const state: StreakState = row[0]
    ? stateOf(row[0] as User)
    : { streakDays: 0, streakBest: 0, lastReadDate: null }
  return streakView(state, date)
}

/**
 * ⭐ 记录「补回的天」—— 补签（当前缺口）与整段修复（历史遗漏段）共用。
 *
 * ⚠️ 写入必须和扣饼干**同一个事务**（调用方传 `tx`）；主键 `(user_id, date)`
 *    保证同一天不会被补两次。重复日期直接跳过（幂等重试不报错）。
 */
export async function recordFilledDays(
  ex: Executor,
  userId: number,
  dates: string[],
  kind: 'makeup' | 'repair',
): Promise<void> {
  const unique = [...new Set(dates.filter((d) => typeof d === 'string' && d.length === 10))]
  if (unique.length === 0) return
  const existing = await ex
    .select({ date: streakFilledDays.date })
    .from(streakFilledDays)
    .where(and(eq(streakFilledDays.userId, userId), inArray(streakFilledDays.date, unique)))
  const have = new Set(existing.map((r) => r.date))
  const rows = unique.filter((d) => !have.has(d)).map((date) => ({ userId, date, kind }))
  if (rows.length > 0) await ex.insert(streakFilledDays).values(rows)
}

/**
 * ⭐ 把补签 / 修复后的连战状态写回 `users`。
 *
 * ⚠️ `users.streak_days / streak_best / last_read_date` 的唯一写入方仍是本文件
 *    （补签服务不直接 UPDATE users，见 domain-write-guard）。
 * ⚠️ 调用方必须在**同一事务**里先锁用户行并扣完饼干。
 */
export async function updateStreakAfterFill(
  ex: Executor,
  userId: number,
  next: { streakDays: number; streakBest: number; lastReadDate?: string | null },
): Promise<void> {
  const patch: { streakDays: number; streakBest: number; lastReadDate?: string | null } = {
    streakDays: next.streakDays,
    streakBest: next.streakBest,
  }
  if (next.lastReadDate !== undefined) patch.lastReadDate = next.lastReadDate
  await ex.update(users).set(patch).where(eq(users.id, userId))
}

export interface ReadResult {
  /** 写回后的最新状态（可直接组装视图） */
  state: StreakState
  counted: boolean
  delta: number
}

/**
 * 记录「某一天读了一句」并落库。
 *
 * ⚠️ @param date 由调用方传**用户实际提交那一刻**所在的那一天
 *    （见 services/scoring.ts：用的是 submissions.created_at，不是打分完成的时刻，
 *    也不是首页那张列表上的 challenge_date）。
 *
 * ⚠️ **幂等**：同一天调多少次都只算一次（纯函数里已挡住）。
 *
 * ⚠️ 只在这条路径上计入 —— 打卡必须**绑定在真实产出上**（一段被评测过的录音）。
 *
 * ⚠️⭐ 并发安全：必须在事务里先 `SELECT ... FOR UPDATE` 锁住用户行，再按最新状态算
 *    并写回，否则两个并发确认会拿同一份旧 `lastReadDate` 互相覆盖。
 *    独立调用走本函数（自己开事务）；已经在事务里的调用方用 `recordReadIn`。
 */
export async function recordRead(userId: number, date: string = today()): Promise<ReadResult> {
  return db.transaction((tx) => recordReadIn(tx, userId, date))
}

/**
 * ⭐ 在调用方事务里记录连战。调用方需保证通过同一个事务执行（本函数会锁用户行）。
 *    与 `makeUpStreak` / `repair` 同锁序：users 行在最前面。
 */
export async function recordReadIn(
  database: Executor,
  userId: number,
  date: string = today(),
): Promise<ReadResult> {
  const [row] = await database
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
    .limit(1)
  if (!row) throw new Error(`用户不存在: ${userId}`)

  const before = stateOf(row)
  const outcome = applyRead(before, date)

  // 没被计入（今天已经读过）就不写库 —— 省一次 UPDATE
  if (!outcome.counted) {
    return { state: before, counted: false, delta: 0 }
  }

  const state: StreakState = {
    streakDays: outcome.streakDays,
    streakBest: outcome.streakBest,
    lastReadDate: outcome.lastReadDate,
  }
  await database
    .update(users)
    .set({
      streakDays: state.streakDays,
      streakBest: state.streakBest,
      lastReadDate: state.lastReadDate,
    })
    .where(eq(users.id, userId))

  return { state, counted: true, delta: outcome.delta }
}
