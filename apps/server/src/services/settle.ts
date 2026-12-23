import { and, eq, isNull } from 'drizzle-orm'
import { dayKey, readingPointsOf, streakMilestoneOf } from '@jushuo/shared'

import { db } from '../db'
import { submissions, users } from '../db/schema'
import type { CookieAward } from '@jushuo/shared'

import { arenaSnapshot, computeCookies, highestInSentence, sentenceTraitsOf } from './cookies'
import { POINT_REASON, grantPoints } from './points'
import { evaluateRewards, type GrantedReward } from './rewards'
import { recordRead } from './streak'
import { countedAsRecord } from './record-rule'

/**
 * ⭐⭐ **确认之后的唯一结算入口**（用户 2026-12-18 定：出分和提交战果拆开）。
 * 规格：docs/design/growth-and-energy.md 与 docs/design/reward-system.md。
 *
 * ⚠️ 必须已经 `confirmed_at`（`countedAsRecord()`）；调用点在确认事务里。
 *    出分时不再调它 —— 那只是拿到成绩单。
 *
 * ~~~
 * ① streak（只算天数，不碰卡）
 * ② 三个成长指标 + 快照落库
 * ③ 奖励规则求值 → 全部走 grantReward(...)
 * ~~~
 *
 * ⚠️⚠️ **只有这一条路径结算**。轮询、幂等重放、任务接管**都不结算** ——
 *    打分是异步的、结果由轮询取回，这条路上「再来一次」的机会太多，
 *    每多一个入口就多一次重复发奖的机会。
 *
 * ⚠️ 调用点：`services/confirm.ts` 写入 confirmed_at 之后；兜底 `services/sweep.ts`
 *    只对已确认且还没结算的行补跑。打分的 finalize 路径不调它。
 *
 * ⚠️ 幂等靠 submissions.cookies_earned IS NULL 这个守卫：
 *    饼干的累加不像发奖那样有唯一键兜底（流水上的唯一键是第二道保险），
 *    重复加一次**不会报错**，
 *    只会让用户的数字凭空变大 —— 这种错最难发现。
 */

export interface SettleResult {
  streakDays: number
  streakBest: number
  /** 这次读有没有被计入（false = 今天已经读过，只发饼干不加天数） */
  streakCounted: boolean
  streakDelta: number
  /** ⭐ 这一把赚到的饼干（含攻克线 —— 端侧靠它显示「还差 X 分」） */
  cookies: CookieAward
  /** ⭐ 这一把确认得到的积分（只增不减的参与累积，prd §7.6a） */
  points: { earned: number; factor: number }
  rewards: GrantedReward[]
}

/**
 * ⭐ **进程内的原子认领**：同一条提交在同一进程里只会被结算一次。
 *
 * ⚠️ 为什么需要它（2026-09 加兜底清扫之后）：判据是"先读 cookies_earned 再写"，
 *    两个并发调用会**都读到 null**、都往下走 —— 而饼干是**累加**的，
 *    重复加一次不会报错，只会让用户的数字凭空变大（这种错最难发现）。
 *    以前只有唯一调用点（scoring 里那条 affectedRows===1 的分支），
 *    现在多了"惰性补跑"（services/sweep.ts）⇒ 并发窗口变成真实存在的。
 *
 * ⚠️ 边界说清楚：它是**进程内**的。多副本同时补跑同一条仍然可能双结算；
 *    本项目 dev/prod 的副本数都是 1（MinReplicas 未调高，见 AGENTS.md）。
 *    真要多副本，这里必须换成数据库层的原子认领
 *    （例如加一列 `settled_at` 并用 `UPDATE ... WHERE settled_at IS NULL` 抢占）。
 */
const inFlight = new Set<string>()

/**
 * @returns 结算结果；null = 这条提交不该结算（没分数 / 已经结算过 / 正在被结算）
 */
export async function settle(userId: number, submissionId: string): Promise<SettleResult | null> {
  if (inFlight.has(submissionId)) return null
  inFlight.add(submissionId)
  try {
    return await settleInner(userId, submissionId)
  } finally {
    inFlight.delete(submissionId)
  }
}

async function settleInner(userId: number, submissionId: string): Promise<SettleResult | null> {
  const [row] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), countedAsRecord()))
    .limit(1)
  if (!row || row.status !== 'scored' || row.score === null) return null
  // ⚠️ 已经结算过（cookies_earned 有值）→ 直接退出。
  //    合法的 0 也会写 0，所以判据是 null 而不是 falsy。
  if (row.cookiesEarned !== null) return null

  const score = Number(row.score)

  // ⚠️ streak 的「读之前」必须在 recordRead 之前取 —— 它对坚持不懈的跨档判定是必需的
  const [before] = await db
    .select({ streakDays: users.streakDays })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const streakBefore = before?.streakDays ?? 0

  // ---- ① streak：只算天数（⚠️ 解冻卡已作废；断档改成花能量补签，见 prd §7.8）----
  const read = await recordRead(userId, dayKey(row.createdAt))

  // ---- ② 饼干：两样历史都**排除本次提交**（难度/词数是句子的属性，不必排除）----
  const [bestSentence, snapshot, traits] = await Promise.all([
    highestInSentence(userId, row.articleId, submissionId),
    arenaSnapshot(row.articleId, submissionId),
    sentenceTraitsOf(row.articleId),
  ])
  /**
   * ⚠️ 与它取代的三维成长值最大的不同：**连续天数不再参与**。
   *    「坚持不懈」与连战本来就是同一个数（已删），连战的回报走补签那条线。
   */
  const cookies = computeCookies({
    score,
    difficulty: traits.difficulty,
    wordCount: traits.wordCount,
    highestInSentence: bestSentence,
    snapshot,
  })
  /**
   * ⭐ 连战里程碑（prd §7.6，用户 2026-12-23 定）：每满 7 天一轮饼干；
   *    只有这一把真的把连战计入了一天（`read.counted`）才可能命中 ——
   *    同一天第二次确认不再发一轮。补签补回的天照常计入连战天数，所以照常触发。
   */
  const milestone = streakMilestoneOf({ streakDays: read.state.streakDays, counted: read.counted })
  const cookiesWithMilestone: typeof cookies = {
    ...cookies,
    earned: cookies.earned + milestone.reward,
    meta: {
      ...cookies.meta,
      ...(milestone.reached
        ? { streakMilestone: { days: milestone.milestoneDays, reward: milestone.reward } }
        : {}),
    },
  }
  /**
   * ⭐ 积分（prd §7.6a）：每一次确认的朗读都给 `round(得分 × 难度系数)`——
   *    不分新句 / 重读 / 是否破前高，也不带单词数；0 分 = 0 积分。
   */
  const points = readingPointsOf({ score, difficulty: traits.difficulty })

  // ---- ③ 奖励：规则求值（全部走 grantReward）----
  const rewards = await evaluateRewards({
    userId,
    submissionId,
    score,
    streakBefore,
    streakAfter: read.state.streakDays,
    // 提交前的全场最高分（榜单最高分，排除本次）—— 首读时是 0，规则里会跟 75 取大
    sentenceTop: snapshot.length > 0 ? Math.max(...snapshot) : 0,
  })

  // ---- ④ 落库（一次性，带守卫）----
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(submissions)
      .set({
        cookiesEarned: cookiesWithMilestone.earned,
        cookieMeta: JSON.stringify(cookiesWithMilestone.meta),
        pointsEarned: points.earned,
        pointsMeta: JSON.stringify({ difficulty: traits.difficulty ?? null, factor: points.factor }),
        streakDelta: JSON.stringify({
          streakDays: read.state.streakDays,
          streakBest: read.state.streakBest,
          counted: read.counted,
          delta: read.delta,
        }),
      })
      // ⚠️ 守卫：只有「还没结算过」的那一次能写进去（见文件头）
      .where(and(eq(submissions.id, submissionId), isNull(submissions.cookiesEarned)))

    const affected = (updated as unknown as [{ affectedRows?: number }])[0]?.affectedRows
    if (Number(affected ?? 0) !== 1) return

    /**
     * ⭐ 积分入账（只增不减，prd §7.6a）：与快照写在同一个事务里，幂等键 = 提交 id。
     *   0 分时 `grantPoints` 不写账本（pointsEarned = 0 的快照照样落下）。
     */
    await grantPoints(tx, {
      userId,
      delta: points.earned,
      reason: POINT_REASON.reading,
      refType: 'submission',
      refId: submissionId,
    })

    /**
     * ⭐ 饼干的累加：加余额 + 记流水。
     *
     * ⚠️⚠️ 幂等**完全靠上面那个 `IS NULL` 守卫**（affectedRows 不为 1 时已经 return）——
     *    所以这里不再自己判一次：两道判断分开写，迟早会不一致。
     * ⚠️ 用 `users.cookies + n` 而不是"读出来再加"：读改写要 `FOR UPDATE`，
     *    而这里已经在一人一行的事务里，交给数据库自增更简单也更准。
     */
    /**
     * ⚠️⚠️ **这里不再直接发饼干**（用户 2026-10 定）。
     *
     * 改成"用户点了结果弹窗那颗状态胶囊（或者直接开始下一次录音）才入账" ——
     * 见 services/cookies.ts 的 `claimCookies`。
     * ⭐ 结算这一步只负责**算出该得多少并落库**（`submissions.cookies_earned` +
     *    `cookie_meta`）—— 那是"这一把该得多少"的**唯一事实**，领取时照它发。
     *
     * ⚠️ 所以 `users.cookies`（可用余额）里**不含未领取的部分** ✗ —— 这是刻意的：
     *    没看到结果就不算拿到 ✓
     * ⚠️ 别把 `grantCookies` 调回来：那样会**发两次**（一次这里、一次领取）✗
     */
  })

  return {
    streakDays: read.state.streakDays,
    streakBest: read.state.streakBest,
    streakCounted: read.counted,
    streakDelta: read.delta,
    cookies: {
      earned: cookiesWithMilestone.earned,
      base: cookiesWithMilestone.base,
      rankFactor: cookiesWithMilestone.rankFactor,
      wordCount: cookiesWithMilestone.wordCount,
    },
    points: { earned: points.earned, factor: points.factor },
    rewards,
  }
}
