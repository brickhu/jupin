import { and, eq } from 'drizzle-orm'
import { ENERGY_DAILY_FLOOR, ENERGY_PER_CHALLENGE, isEnergyPassActive, today as dayOf } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { energyLedger, users } from '../db/schema'

/**
 * ⭐ 能量值 —— 替代「每天 N 次挑战机会」。
 * 规格：docs/design/growth-and-energy.md 第 2 节。
 *
 * ⚠️⚠️ 与旧额度**最大的结构差别**：额度每天重置、能从 submissions 现算；
 *    能量**跨天留存**（昨天剩的点数今天还在，那正是钩子），所以必须落库。
 *
 * ⚠️⚠️ **流水是真相，users.energy 是缓存**。两者一律在**同一个事务里**写 ——
 *    分开写就一定会漂移，而「余额和流水对不上」是最难查的一类问题
 *    （没有任何东西看起来是坏的）。
 *
 * ⚠️ 所有加减都走 **SELECT ... FOR UPDATE → 算 → UPDATE**，不写 SQL 表达式：
 *    行锁在手时读改写是安全的，而写成 energy = energy - 2 这种表达式
 *    反而看不出"到底扣没扣成"（要靠 affectedRows 判断，很容易漏）。
 *
 * ⚠️ 两阶段：**受理时锁 → 接口返回时结算**（这是两个问题，不要混）：
 *    · 锁 —— 防并发提交把同一份能量用两遍
 *    · 结算 —— 成功实扣、失败解锁退回
 */

/** 流水的 reason 取值。奖励规则的 code 也走这个字段 */
/**
 * ⚠️⚠️⚠️ **哪几个函数自己开事务 —— 别在别人的事务里调它们**
 *
 * 这个坑在本项目里**踩了两次**（2026-10），两次的症状完全不同、都很难查：
 *
 * | 误用的函数 | 后果 |
 * |---|---|
 * | `grantEnergy` | **静默地不在同一个事务里**：我的事务回滚了，能量却已经加上 ⇒ **白送** |
 * | `readEnergy`  | **死锁**：它内部走 `topUpEnergy`（自己开事务去锁同一行）⇒ 我这边锁着，它等到超时，**卡 50 秒才 500** |
 *
 * ⇒ 规矩：**在 `db.transaction(async (tx) => …)` 里，只能用接受 `Executor` 的那些**：
 *      · 加能量 → `addEnergy(tx, …)`
 *      · 花能量 → `spendEnergy(tx, …)`
 *      · 读余额 → **直接用你事务里已经锁住的那一行的 `energy`**（别再查）
 *
 * ⚠️ 而 `grantEnergy` / `readEnergy` / `topUpEnergy` / `holdChallengeEnergy` /
 *    `releaseChallengeEnergy` 这几个**自己开事务**，只在**事务之外**用。
 */
export const ENERGY_REASON = {
  dailyTopUp: 'daily_topup',
  hold: 'challenge_hold',
  release: 'challenge_release',
  purchase: 'purchase',
  admin: 'admin',
  /** 历史遗留：旧口径补签曾写能量流水；现补签花饼干（services/makeup.ts），不再写这里 */
  makeup: 'streak_makeup',
  /** ⭐ 吃饼干换来的能量（见 services/cookies.ts 的 exchangeCookiesForEnergy） */
  exchange: 'exchange',
  /**
   * ⭐ 看激励视频广告补的能量（见 services/ad-energy.ts / prd §7.7）。
   * ⚠️ `refType` 固定 `'ad'`、`refId` 是**客户端按一次动作生成的 requestId** ——
   *    两者一起构成幂等键，所以连点 / 重试不会被发两次。
   */
  adReward: 'ad_reward',
  /**
   * ⭐ 购买无限能量包（用户 2026-12-18：「无限能量购买，不记录一条能量流水？」）——
   *   **权益流水**：`delta = 0`（不改 `users.energy`，只延长截止时间），
   *   让能量流水里也能看到「购买无限能量包」这一笔（见 recordInfinitePassPurchase）。
   */
  infinitePass: 'infinite_pass',
} as const

/** 读余额（行锁住的版本，供事务内部复用） */
async function lockedEnergy(ex: Executor, userId: number): Promise<number | null> {
  const [row] = await ex
    .select({ energy: users.energy })
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
  return row ? row.energy : null
}

/**
 * ⭐ 每日补足 —— **惰性 + 幂等**，不引入定时任务。
 *
 * ~~~
 * if (energyDate != today) { energy = max(energy, 3); energyDate = today }
 * ~~~
 *
 * ⚠️ 用 **max 而不是「重置为 3」**：充值 / 奖励来的点数不会被每一天抹掉。
 * ⚠️ 幂等靠 energyDate：同一天调多少次都只补一次。
 * ⚠️ **无限能量生效期直接返回余额**：不补足、不写 daily_topup 流水（prd §7.7）；
 *    到期后的第一次读再补，energyDate 因此保持旧值。
 *
 * @returns 补足之后的余额
 */
export async function topUpEnergy(userId: number, now: Date = new Date()): Promise<number> {
  const day = dayOf(now)

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        energy: users.energy,
        date: users.energyDate,
        infiniteUntil: users.energyInfiniteUntil,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
    if (!row) return 0
    /**
     * ⭐⭐ **无限能量生效期不补足、也不写流水**（prd §7.7）。
     *    余额在这段时间里不用于扣费；到期后的第一次读会照常补到 100%
     *    （那一笔 daily_topup 记在到期之后，不会混进无限期）。
     *    ⚠️ 不更新 energyDate：否则到期当天会因为"今天已经补过了"而拿不到补足。
     */
    if (isEnergyPassActive(row.infiniteUntil, now)) return row.energy
    if (row.date === day) return row.energy

    const next = Math.max(row.energy, ENERGY_DAILY_FLOOR)
    await tx.update(users).set({ energy: next, energyDate: day }).where(eq(users.id, userId))

    // 补了多少记多少 —— 没补（本来就 >= 3）就不写流水，免得留一堆 delta=0 的行
    if (next > row.energy) {
      await tx.insert(energyLedger).ignore().values({
        userId,
        delta: next - row.energy,
        reason: ENERGY_REASON.dailyTopUp,
        refType: 'day',
        refId: day,
      })
    }
    return next
  })
}

/** 读余额（先补足再读 —— 所有读余额的地方都必须经过它） */
export async function readEnergy(userId: number, now: Date = new Date()): Promise<number> {
  return topUpEnergy(userId, now)
}

/** 这条提交锁过能量没有（幂等判据） */
async function ledgerRow(
  ex: Executor,
  reason: string,
  userId: number,
  submissionId: string,
): Promise<boolean> {
  const [row] = await ex
    .select({ id: energyLedger.id })
    .from(energyLedger)
    .where(
      and(
        eq(energyLedger.reason, reason),
        eq(energyLedger.refType, 'submission'),
        eq(energyLedger.refId, submissionId),
        eq(energyLedger.userId, userId),
      ),
    )
    .limit(1)
  return !!row
}

/**
 * ⭐ 受理时**锁**住这次挑战要消耗的能量。
 *
 * ⚠️ 幂等：同一条提交重复锁只会生效一次（重试、并发重发都不会多扣）。
 * ⚠️ 余额不够时**整个事务回滚**（流水一行都不留），返回 `'insufficient'` 让路由回 429。
 * ⚠️⚠️ **无限能量生效期不扣**：返回 `'infinite'`，**一行流水都不写**
 *    （prd §7.7：检测不扣能量、不产生流水）。判据在事务内、与余额同一次行锁，
 *    所以"买包"和"提交"并发时也不会出现半扣。
 */
export type ChallengeEnergyResult = 'charged' | 'infinite' | 'insufficient'

export async function holdChallengeEnergy(
  userId: number,
  submissionId: string,
  now: Date = new Date(),
): Promise<ChallengeEnergyResult> {
  await topUpEnergy(userId, now)
  return db.transaction((tx) => holdChallengeEnergyIn(tx, userId, submissionId, now))
}

/**
 * ⭐ **事务内的版本** —— 给"锁能量和写别的行必须原子"的调用方用。
 *
 * ⚠️⚠️ 为什么会需要它（2026-10 实际踩到的）：受理提交的顺序是
 *    ① 锁能量 → ② 落 `submissions` 行。②失败时①那笔预扣就**泄漏**在账本里 ——
 *    用户看到"提交失败"，账上却照样少了 2 点。
 *    ⇒ 把两步放进**同一个事务**，②一抛异常，①**自动回滚**（这就是"事务回退"）。
 *
 * ⚠️ 必须由调用方先把 `topUpEnergy` 跑掉（它自己开事务，不能嵌在里面）——
 *    所以这个函数**只做扣减**，不碰每日补足。
 * ⚠️ 走公用的 `spendEnergy`（扣减的唯一实现），而不是在这里再写一遍"读改写余额 + 记流水"。
 * ⚠️ `'duplicate'`（重试 / 并发重复锁同一条提交）在这里**要当成功** ——
 *    调用方只关心"这条提交的能量锁住了没有"。
 * ⚠️ 无限能量包生效期内**不调 spendEnergy**：那会写一条 challenge_hold 流水，
 *    而需求是"不产生流水"。先锁同一行读截止时间，再决定走哪条路。
 */
export async function holdChallengeEnergyIn(
  ex: Executor,
  userId: number,
  submissionId: string,
  now: Date = new Date(),
): Promise<ChallengeEnergyResult> {
  /**
   * ⚠️ 先查"这条提交已经锁过没有"：重试 / 重发时那一笔是**买包之前**扣的，
   *    不能因为现在生效中就报成 'infinite'（那会让 energyState 说"没扣"，而钱已经扣了）。
   */
  if (await ledgerRow(ex, ENERGY_REASON.hold, userId, submissionId)) return 'charged'

  const [row] = await ex
    .select({ until: users.energyInfiniteUntil })
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
  if (!row) return 'insufficient'
  if (isEnergyPassActive(row.until, now)) return 'infinite'

  const spent = await spendEnergy(ex, {
    userId,
    amount: ENERGY_PER_CHALLENGE,
    reason: ENERGY_REASON.hold,
    refType: 'submission',
    refId: submissionId,
  })
  return spent === 'ok' || spent === 'duplicate' ? 'charged' : 'insufficient'
}

/**
 * ⭐ 读**无限能量包**的截止时间 + 当前是否生效。
 *
 * ⚠️ 与 `readEnergy` 一样先做每日补足：余额在生效期内不用于扣费，但到期后要接着用，
 *    不能让它在生效期内变成旧值。
 * ⚠️ 两个查询（补足 + 读截止）都拿到之后才组装 —— 不要把补足写进事务里再查。
 */
export interface EnergyState {
  /** 余额（百分比） */
  energy: number
  /** 无限能量截止时间；null = 没有 */
  infiniteUntil: Date | null
  /** 现在是否生效 —— 端侧显示 ♾️ 的依据 */
  infinite: boolean
}

export async function readEnergyState(
  userId: number,
  now: Date = new Date(),
): Promise<EnergyState> {
  const energy = await readEnergy(userId, now)
  const [row] = await db
    .select({ until: users.energyInfiniteUntil })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const until = row?.until ?? null
  return { energy, infiniteUntil: until, infinite: isEnergyPassActive(until, now) }
}

/**
 * ⭐ 结算：打分**失败**时把锁退回。
 *
 * ⚠️ 用户可见的说法是「这次检测没通过，**能量已退回**」——
 *    讯飞那边失败也可能计费，那是我们承担的成本，不转嫁给用户
 *    （读不出来还扣钱，解释不通）。
 * ⚠️ 幂等：没锁过就什么都不做；已经退过也不再退。
 *
 * @returns 是否真的退了一笔
 */
export async function releaseChallengeEnergy(userId: number, submissionId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await ledgerRow(tx, ENERGY_REASON.hold, userId, submissionId))) return false
    if (await ledgerRow(tx, ENERGY_REASON.release, userId, submissionId)) return false

    const energy = await lockedEnergy(tx, userId)
    if (energy === null) return false

    await tx.update(users).set({ energy: energy + ENERGY_PER_CHALLENGE }).where(eq(users.id, userId))
    await tx.insert(energyLedger).values({
      userId,
      delta: ENERGY_PER_CHALLENGE,
      reason: ENERGY_REASON.release,
      refType: 'submission',
      refId: submissionId,
    })
    return true
  })
}

/**
 * ⭐⭐ **无限能量包购买的权益流水**（用户 2026-12-18：购买无限能量要记一条能量流水）。
 *
 * ⚠️ `delta = 0`：买无限能量包不改点数余额（`users.energy` 不动，只延长截止时间），
 *    所以流水里的变动值是 0。但**仍然写一行**到 `energy_ledger` —— 能量流水页据此展示
 *    「购买无限能量包」这笔（端侧把 delta=0 的那条显示成 ∞，绿色）。
 * ⚠️ 对账 `pnpm db:energy` 的口径是 `SUM(energy_ledger.delta) = users.energy` —— delta=0 不影响它。
 * ⚠️ 幂等键 = `(reason='infinite_pass', refType='purchase', refId=outTradeNo, userId)`：
 *    同一笔订单重复发货（推送重试 / 查单兜底）也只会留一行（`.ignore()` + unique index 兜底）。
 * ⚠️ 只由 services/energy-pass.ts 的 extendEnergyPass 在发货同一事务里调用（本文件是
 *    energy_ledger 的唯一写入方，见 domain-write-guard）。
 */
export async function recordInfinitePassPurchase(
  ex: Executor,
  input: { userId: number; outTradeNo: string },
): Promise<void> {
  if (!input.outTradeNo) return
  await ex
    .insert(energyLedger)
    .ignore()
    .values({
      userId: input.userId,
      delta: 0,
      reason: ENERGY_REASON.infinitePass,
      refType: 'purchase',
      refId: input.outTradeNo,
    })
}

/**
 * ⭐ 入账的**事务内实现** —— 供 grantEnergy 与奖励系统共用。
 *
 * ⚠️ 幂等键是 (reason, refType, refId, user)：同一条规则对同一个对象只发一次。
 *    重放、补跑、并发、改配置，全靠它兜底。
 */
export async function addEnergy(
  ex: Executor,
  input: { userId: number; amount: number; reason: string; refType: string; refId: string },
): Promise<boolean> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) return false

  const [dup] = await ex
    .select({ id: energyLedger.id })
    .from(energyLedger)
    .where(
      and(
        eq(energyLedger.reason, input.reason),
        eq(energyLedger.refType, input.refType),
        eq(energyLedger.refId, input.refId),
        eq(energyLedger.userId, input.userId),
      ),
    )
    .limit(1)
  if (dup) return false

  const energy = await lockedEnergy(ex, input.userId)
  if (energy === null) return false

  await ex.update(users).set({ energy: energy + input.amount }).where(eq(users.id, input.userId))
  await ex.insert(energyLedger).values({
    userId: input.userId,
    delta: input.amount,
    reason: input.reason,
    refType: input.refType,
    refId: input.refId,
  })
  return true
}

/**
 * ⭐⭐ **花能量**（出账）—— 与 `addEnergy` 方向相反的那一头。
 *
 * ⚠️⚠️ 它是**能量扣减的唯一实现**：目前由 `holdChallengeEnergy`（挑战锁）使用；
 *    补签现在花饼干，不走能量扣减。
 *    以前扣减的代码有两份（各自读改写余额 + 记流水），改一处漏一处就会
 *    "余额扣了但流水没记"——而那种错在对账时才看得出来。
 *
 * ⚠️ 余额检查与扣减**必须在同一个事务里**（传进来的 `ex` 就是事务），
 *    否则两个人能同时通过检查、把同一份能量花两遍。
 *
 * @returns
 *   · 'ok'           真的扣了
 *   · 'duplicate'    这一笔（reason + refType + refId）已经扣过 —— **没重复扣**
 *   · 'insufficient' 余额不够 —— **一行流水都没留**
 */
export type SpendResult = 'ok' | 'duplicate' | 'insufficient'

export async function spendEnergy(
  ex: Executor,
  input: { userId: number; amount: number; reason: string; refType: string; refId: string },
): Promise<SpendResult> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) return 'insufficient'

  // ① 这一笔扣过没有？幂等键是 (reason, ref_type, ref_id, user_id) —— 与入账同一个
  const [dup] = await ex
    .select({ id: energyLedger.id })
    .from(energyLedger)
    .where(
      and(
        eq(energyLedger.reason, input.reason),
        eq(energyLedger.refType, input.refType),
        eq(energyLedger.refId, input.refId),
        eq(energyLedger.userId, input.userId),
      ),
    )
    .limit(1)
  if (dup) return 'duplicate'

  // ② 余额够不够（行锁住）
  const energy = await lockedEnergy(ex, input.userId)
  if (energy === null || energy < input.amount) return 'insufficient'

  await ex.update(users).set({ energy: energy - input.amount }).where(eq(users.id, input.userId))
  await ex.insert(energyLedger).values({
    userId: input.userId,
    delta: -input.amount,
    reason: input.reason,
    refType: input.refType,
    refId: input.refId,
  })
  return 'ok'
}

/**
 * ⭐ 入账（充值 / 行为奖励 / 运营补偿）—— **奖励系统唯一的下发口**。
 *
 * ⚠️ reason 传奖励规则的 code（比如 streak_freeze_7），这样流水能追溯到规则。
 *
 * @returns 是否真的发了（false = 幂等命中 / 已发过 / 金额非正）
 */
export async function grantEnergy(input: {
  userId: number
  amount: number
  reason: string
  refType: string
  refId: string
}): Promise<boolean> {
  return db.transaction((tx) => addEnergy(tx, input))
}
