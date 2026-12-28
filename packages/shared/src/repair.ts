import { addDays } from './day'
import type { StreakState } from './streak'

/**
 * ⭐⭐ **整段修复** —— 连战日历下方「快速修复」与日历漏读日背后的规则（prd §7.8）。
 *
 * 和「补签」是两件事：
 *   · 补签：填**当前断档**（lastReadDate 到今天之间），100 饼干/天，最多 3 天；
 *   · 修复：补**历史连续遗漏段**，200 饼干/天，**必须整段一起补**（没有单日修复）。
 *
 * ## 方案怎么生成
 *
 * 从当前连战（最后一段连续覆盖的日子）向前回溯：
 *   上一个读过的连续段 ←(整段遗漏)→ 当前段
 *   再上一个读过的连续段 ←(整段遗漏)→（已累计的段）
 * 每跨过一个历史连续段就得到一个方案：要补的遗漏日期是**累计的**，
 * 恢复后的连战 = 当前连战 + 所有要补的遗漏天 + 被接上的历史连续段天数。
 *
 * 例：当前 8 天；前面漏 12/18–19（2 天），再前面连续 20 天 → 补 2 天恢复 30 天；
 * 更前面漏 11/25–27（3 天），再前面连续 27 天 → 累计补 5 天恢复 60 天。
 *
 * ⚠️ 这里不按日期远近做梯度定价：修复统一 200 饼干/天（`COOKIES_PER_REPAIR_DAY`）。
 */

/** 修复一天要多少饼干（固定单价，不按日期梯度定价） */
export const COOKIES_PER_REPAIR_DAY = 200

/**
 * 最多回溯多少天（从服务端今天起算）。
 * ⚠️ 修复不能无止境：只允许补最近 60 天内的历史遗漏段。
 *    多邻国的「当前断档修复」窗口约 48 小时，但句拼的修复是「补历史遗漏段」，
 *    48 小时会把 30/60 天的整段修复示例全部作废 ⇒ 取 60 天作为有界窗口。
 */
export const REPAIR_LOOKBACK_DAYS = 60

/** 最多返回最近几个方案（接近当前连战的排在前面） */
export const MAX_REPAIR_PLANS = 5

export interface RepairPlan {
  /** 要补的遗漏日期（升序、去重、累计；整段一起） */
  dates: string[]
  /** 要补的天数 = dates.length */
  days: number
  /** 总价 = days × COOKIES_PER_REPAIR_DAY */
  cost: number
  /** 修复后的当前连战天数（当前连战 + 遗漏天 + 接上的历史段天数） */
  restoredStreak: number
}

export interface RepairPlanOptions {
  lookbackDays?: number
  maxPlans?: number
  /** 服务端今天（'YYYY-MM-DD'）—— 回溯窗口从这一天起算；缺省用 lastReadDate（纯函数测试用） */
  today?: string
}

/**
 * ⭐⭐ 给定当前连战状态与「已覆盖的日期集合」（确认过的朗读日 + 已补/已修复的天），
 * 算出可选的整段修复方案（最近的在前）。
 *
 * @param state       连战状态（StreakState 的当前 streakDays / streakBest / lastReadDate）
 * @param coveredDays 已经算作「读过 / 已补回」的日期（'YYYY-MM-DD'），可含多余/重复值
 * @param options     lookbackDays / maxPlans（默认走常量，测试可注入）
 */
export function repairPlansOf(
  state: StreakState,
  coveredDays: Iterable<string>,
  options: RepairPlanOptions = {},
): RepairPlan[] {
  const last = state.lastReadDate
  if (!last || state.streakDays <= 0) return []

  const lookback = Math.max(1, Math.floor(options.lookbackDays ?? REPAIR_LOOKBACK_DAYS))
  const maxPlans = Math.max(0, Math.floor(options.maxPlans ?? MAX_REPAIR_PLANS))
  if (maxPlans === 0) return []

  const covered = new Set<string>()
  for (const d of coveredDays) {
    // 保留 lastReadDate 当天（用来确认当前段覆盖），忽略未来日期
    if (typeof d === 'string' && d.length === 10 && d <= last) covered.add(d)
  }

  /**
   * 当前连战的实际覆盖：一般与 `state.streakDays` 一致（含补签/修复补回的天）。
   * 若历史数据里当前段覆盖得更长（例如旧的补签没有落填充表），取较大者作为
   * 当前段长度，并从 lastReadDate 往前数到当前段起点；避免生成「0 天遗漏」的假方案。
   */
  let currentRun = 0
  let runCursor = last
  while (covered.has(runCursor)) {
    currentRun++
    runCursor = addDays(runCursor, -1)
  }
  const baseStreak = Math.max(state.streakDays, currentRun)
  /** 窗口从「服务端今天」起算（缺省 lastReadDate，仅为纯函数调用方便） */
  const anchor = options.today && options.today > last ? options.today : last
  const earliest = addDays(anchor, -lookback)

  let cursor = addDays(last, -baseStreak)
  let connected = baseStreak
  let gapDays = 0
  let dates: string[] = []
  const plans: RepairPlan[] = []

  while (cursor >= earliest && plans.length < maxPlans) {
    // ① 向前找出这一整段遗漏（连续没有覆盖的日期）
    const gapDesc: string[] = []
    while (cursor >= earliest && !covered.has(cursor)) {
      gapDesc.push(cursor)
      cursor = addDays(cursor, -1)
    }
    // 超出回溯窗口 / 前面没有任何已读记录 → 停止（更早的方案都不可达）
    if (cursor < earliest || !covered.has(cursor)) break

    // ② 接上上一段连续覆盖的历史
    let segment = 0
    // ⚠️ 段长必须完整统计（可能延伸过回溯窗口边界），否则 restoredStreak 会少算
    while (covered.has(cursor)) {
      segment++
      cursor = addDays(cursor, -1)
    }

    /**
     * ⚠️ 不变式：上一段覆盖前一定隔着至少一天遗漏（否则它本来就该在当前段里）。
     *    真遇到 0 天遗漏说明数据异常，直接停止，不生成「0 元修复」的方案。
     */
    if (gapDesc.length === 0 || segment === 0) break

    // gapDesc 是从近到远收集的 → 反过来变成升序，并放在已累计日期的前面（更早）
    const gapAsc = gapDesc.reverse()
    dates = [...gapAsc, ...dates]
    gapDays += gapAsc.length
    connected += gapAsc.length + segment

    plans.push({
      dates: [...dates],
      days: gapDays,
      cost: gapDays * COOKIES_PER_REPAIR_DAY,
      restoredStreak: connected,
    })
  }

  return plans
}
