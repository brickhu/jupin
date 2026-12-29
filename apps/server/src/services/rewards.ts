import { and, count, eq, gte } from 'drizzle-orm'
import { TOP_RECORD_FLOOR, dayStartUtc, today as dayOf } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { rewardGrants, rewardRules, users } from '../db/schema'
import { addEnergy } from './energy'

/**
 * ⭐ 奖励系统 —— 规则可增删，但**下发只有一条路**（grantReward）。
 * 规格：docs/design/reward-system.md。
 *
 * ⚠️⚠️ 三条硬约束，改这个文件之前先读：
 *    ① **触发器是封闭枚举**（streak_milestone / sentence_top_exceed），
 *       不是自由表达式。加新触发点要发版，但不改求值器 ——
 *       自由表达式引擎没法测、也没法向用户解释。
 *    ② **改配置不追溯**：规则只对 starts_at 之后的事件生效（靠 reward_grants 落库）。
 *    ③ **幂等**：unique(rule_code, ref_type, ref_id, user_id) 是整套系统的安全底。
 *
 * ⚠️ 结算**只在一个地方发生**（services/settle.ts），轮询 / 幂等重放 / 任务接管
 *    都不结算 —— 否则同一次挑战会被发好几次。
 */

export const TRIGGER = {
  /**
   * ⚠️ 这里原来有 `streakMilestone`（连续 7 天发 1 张解冻卡）——
   *    2026-10 随解冻卡整体作废（prd §7.8）。**断档不再发道具，改成花饼干补签 / 整段修复**，
   *    于是"按连战发东西"这件事没有了：连战本身仍然记着，只是不再发奖。
   */
  /** 本次得分 严格大于 max(提交前的全场最高分, threshold) */
  sentenceTopExceed: 'sentence_top_exceed',
} as const

/** ⚠️ 只剩 energy —— 'unfreeze' 那种奖励 2026-10 已作废 */
export type RewardKind = 'energy'

/** 预设规则的 code —— 与 reward_rules.code 一一对应 */
/** ⚠️ 这里**只有一条**规则 —— 「按连战发道具」随解冻卡整体下线（2026-10），
 *  它的配置行已由迁移 0068 删掉（见那条迁移的说明：为什么删而不是关）。 */
export const RULE_CODE = {
  sentenceTopRecord: 'sentence_top_record',
} as const

export interface RewardRule {
  code: string
  trigger: string
  /** 解析后的结构化参数（threshold 等） */
  params: { threshold?: number }
  rewardKind: RewardKind
  rewardAmount: number
  enabled: boolean
  dailyCap: number | null
  lifetimeCap: number | null
}

export async function listRules(database: Executor = db): Promise<RewardRule[]> {
  const rows = await database.select().from(rewardRules)
  return rows.map((r) => ({
    code: r.code,
    trigger: r.trigger,
    params: parseParams(r.params),
    rewardKind: r.rewardKind as RewardKind,
    rewardAmount: r.rewardAmount,
    enabled: r.enabled,
    dailyCap: r.dailyCap,
    lifetimeCap: r.lifetimeCap,
  }))
}

function parseParams(raw: string | null): { threshold?: number } {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as { threshold?: number }
    return typeof parsed?.threshold === 'number' ? { threshold: parsed.threshold } : {}
  } catch {
    // ⚠️ 一条坏配置不该把整个结算带崩 —— 当成"没有参数"用默认值
    return {}
  }
}

/**
 * ⭐ 把两条预设规则写进库（**幂等**，只在缺的时候插）。
 *
 * ⚠️ 为什么要有它：规则表是唯一的配置源，空表 = 什么都不发 ——
 *    而"什么都不发"是**静默**的，没人会报错。启动时补一次，杜绝这种状态。
 * ⚠️ 只在**缺**的时候插：运营改过的阈值不会被启动覆盖（改配置不追溯）。
 */
export async function ensureDefaultRules(): Promise<void> {
  await db
    .insert(rewardRules)
    .ignore()
    .values([
      {
        code: RULE_CODE.sentenceTopRecord,
        trigger: TRIGGER.sentenceTopExceed,
        params: JSON.stringify({ threshold: TOP_RECORD_FLOOR }),
        rewardKind: 'energy',
        rewardAmount: 1,
        /**
         * ⚠️⚠️ **默认关**（用户 2026-10-15 定：「现在只奖励饼干，从来没说要奖励能量」）。
         *
         * 规则**留着**是为了"可配置"这条能力（`reward_rules` 是唯一配置源，运营想开就开），
         * 但**产品现行的口径里没有它** —— 破全场纪录**不发能量**。
         *
         * ⚠️ 只在**这个默认值**上关是不够的：本函数用 `.ignore()`（**只插不更**），
         *    已经有那一行的环境**不会被这里改到** ⇒ 存量环境靠迁移 0067 关。
         *    ⇒ **两处必须同时改**（新环境看这里、老环境看迁移），少一处就会出现
         *      "本机关了、线上还在发"这种最难查的分叉。
         */
        enabled: false,
      },
    ])
}

/* ------------------------------------------------------------------ */
/* 求值                                                                */
/* ------------------------------------------------------------------ */

export interface RewardContext {
  userId: number
  submissionId: string
  score: number
  /** 本次读之前 / 之后的连续天数 */
  streakBefore: number
  streakAfter: number
  /** 提交前的**全场最高分**（榜单最高分，排除本次提交） */
  sentenceTop: number
  /** 本条提交之前存的「上次发卡时的 streakDays」 */
  now?: Date
}

export interface GrantedReward {
  ruleCode: string
  kind: RewardKind
  amount: number
}

/**
 * ⭐ 求值 + 发放。返回**这一条提交实际发出的奖励**（结果页要展示）。
 *
 * ⚠️ （原来这里会改 users.unfreezeMarkerStreak —— 规则 A 的记账位；
 *    规则 A 与那一列 2026-10 一起删了。）
 *    只在真的发出去了才推进，否则下一次还得重来。
 */
export async function evaluateRewards(
  ctx: RewardContext,
  database: Executor = db,
): Promise<GrantedReward[]> {
  const rules = (await listRules(database)).filter((r) => r.enabled)
  const out: GrantedReward[] = []
  const now = ctx.now ?? new Date()

  for (const rule of rules) {
    const threshold = rule.params.threshold
    if (typeof threshold !== 'number') continue

    let matched = false

    if (rule.trigger === TRIGGER.sentenceTopExceed) {
      /**
       * ⭐ 奖励**真正的破纪录者**：本次得分必须**严格大于**
       *    max(提交前的全场最高分, 75)。
       *
       * ⚠️ 严格大于 ⇒ **追平不算**（全场最高 96 时，再读一个 96 不发，97 才发）。
       * ⚠️ 基准是**全场最高分**，不是"我在这句的历史最高分" —— 这两件事在
       *    自我超越里也是分开的，别顺手统一（见 growth-and-energy.md 第 10 节）。
       * ⚠️ 首读（全场还没人）时 sentenceTop = 0 ⇒ 基准就是 75 ⇒ 76 分以上才发。
       */
      matched = ctx.score > Math.max(ctx.sentenceTop, threshold)
      if (matched) {
        const granted = await grantRewardIn(database, {
            userId: ctx.userId,
            ruleCode: rule.code,
            kind: rule.rewardKind,
            amount: rule.rewardAmount,
            refType: 'submission',
            refId: ctx.submissionId,
            now,
          })
        if (granted) {
          out.push({ ruleCode: rule.code, kind: rule.rewardKind, amount: rule.rewardAmount })
        }
      }
      continue
    }

    // 未知触发器：说明代码和库里的配置对不上（比如回滚了代码但没停规则）。
    // ⚠️ 不静默跳过 —— 静默跳过会让"配置看着是开的、其实从来没生效"。
    console.warn('[rewards] 未知触发器，已跳过：' + rule.code + ' / ' + rule.trigger)
  }

  return out
}

/* ------------------------------------------------------------------ */
/* 下发（唯一入口）                                                     */
/* ------------------------------------------------------------------ */

/**
 * ⭐⭐ **下发奖励的唯一入口** —— 加规则不用动这里。
 *
 * ~~~
 * ① 幂等命中？          → 退出
 * ② 配额（日 / 终身）超了？ → 退出
 * ③ 写发放流水（唯一键兜底并发）
 * ④ 落地：energy → 加余额 + 流水（⚠️ 原来还有 unfreeze → 插一张卡，已作废）
 * ~~~
 *
 * ⚠️ ③④ 必须在**同一个事务**里：只写了发放记录、东西没给出去，
 *    用户会永远拿不到（幂等键把它挡住了）。
 * ⚠️ 新增一种奖励**种类**（比如以后发"皮肤"）= 只在 ④ 加一个分支。
 */
export async function grantReward(input: {
  userId: number
  ruleCode: string
  kind: RewardKind
  amount: number
  refType: string
  refId: string
  now?: Date
}): Promise<boolean> {
  return db.transaction((tx) => grantRewardIn(tx, input))
}

/**
 * ⭐ 在调用方给定的事务/执行器里下发奖励。
 *    结算已经持有确认事务时用这个入口，不能在里面再开新事务。
 */
export async function grantRewardIn(
  database: Executor,
  input: {
    userId: number
    ruleCode: string
    kind: RewardKind
    amount: number
    refType: string
    refId: string
    now?: Date
  },
): Promise<boolean> {
  const now = input.now ?? new Date()

    // ① 幂等
    const [dup] = await database
      .select({ id: rewardGrants.id })
      .from(rewardGrants)
      .where(
        and(
          eq(rewardGrants.ruleCode, input.ruleCode),
          eq(rewardGrants.refType, input.refType),
          eq(rewardGrants.refId, input.refId),
          eq(rewardGrants.userId, input.userId),
        ),
      )
      .limit(1)
    if (dup) return false

    // ② 配额 —— 防正反馈失控（奖励发能量 ⇒ 多读 ⇒ 更多提交 ⇒ 更多奖励）
    const [rule] = await database
      .select()
      .from(rewardRules)
      .where(eq(rewardRules.code, input.ruleCode))
      .limit(1)
    if (rule) {
      if (rule.dailyCap !== null) {
        const [row] = await database
          .select({ n: count() })
          .from(rewardGrants)
          .where(
            and(
              eq(rewardGrants.userId, input.userId),
              eq(rewardGrants.ruleCode, input.ruleCode),
              gte(rewardGrants.createdAt, dayStartUtc(dayOf(now))),
            ),
          )
        if (Number(row?.n ?? 0) >= rule.dailyCap) return false
      }
      if (rule.lifetimeCap !== null) {
        const [row] = await database
          .select({ n: count() })
          .from(rewardGrants)
          .where(
            and(eq(rewardGrants.userId, input.userId), eq(rewardGrants.ruleCode, input.ruleCode)),
          )
        if (Number(row?.n ?? 0) >= rule.lifetimeCap) return false
      }
    }

    // ③ 发放流水（reward_kind / reward_amount 存**快照**：规则后来改了，历史不变）
    await database.insert(rewardGrants).values({
      userId: input.userId,
      ruleCode: input.ruleCode,
      refType: input.refType,
      refId: input.refId,
      rewardKind: input.kind,
      rewardAmount: input.amount,
    })

    // ④ 落地
    // ⚠️ 只剩一种 kind（energy）—— 不再需要分支。加新种类时这里重新长出分支。
    //    reason 用规则 code，流水能追溯到规则
    await addEnergy(database, {
      userId: input.userId,
      amount: input.amount,
      reason: input.ruleCode,
      refType: input.refType,
      refId: input.refId,
    })

    return true
}
