import { and, eq, isNull } from 'drizzle-orm'
import { dayKey } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { submissions, users } from '../db/schema'
import type { CookieAward, ReadingPointsAward } from '@jushuo/shared'

import { arenaSnapshot, computeCookies, highestInSentence } from './cookies'
import { POINT_REASON, grantPoints } from './points'
import { computeReadingPointsOf, parseWordScoresOf } from './reading-points'
import { evaluateRewards, type GrantedReward } from './rewards'
import { recordReadIn } from './streak'
import { countedAsRecord } from './record-rule'

/**
 * ⭐⭐ **确认之后的唯一结算入口**（用户 2026-12-18 定：出分和提交战果拆开）。
 * 规格：docs/design/growth-and-energy.md 与 docs/design/reward-system.md。
 *
 * ⚠️ 必须已经 `confirmed_at`（`countedAsRecord()`）；确认流程在外层事务里调用 `settleIn`。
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
 * ⚠️ 调用点：`services/confirm.ts` 在同一个确认事务里调用 `settleIn`；兜底
 *    `services/sweep.ts` 调独立的 `settle`（它自己开事务并锁用户行）。
 *    打分的 finalize 路径不调它。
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
  points: ReadingPointsAward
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
 * ⚠️ 现在真正的并发边界在数据库层：独立 `settle` 先开事务锁用户行，再在
 *    `settleIn` 里锁提交行并检查 `cookies_earned IS NULL`；多副本也因此串行。
 *    这个进程内 Set 只是同进程重复调用的快速过滤，不再承担跨进程正确性。
 */
const inFlight = new Set<string>()

/**
 * @returns 结算结果；null = 这条提交不该结算（没分数 / 已经结算过 / 正在被结算）
 */
export async function settle(userId: number, submissionId: string): Promise<SettleResult | null> {
  if (inFlight.has(submissionId)) return null
  inFlight.add(submissionId)
  try {
    return await db.transaction(async (tx) => {
      /** ⚠️ 与确认同锁序：先锁用户行，再让 `settleIn` 锁提交行。 */
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update').limit(1)
      return settleIn(tx, userId, submissionId)
    })
  } finally {
    inFlight.delete(submissionId)
  }
}

/**
 * ⭐ 在调用方事务里结算。调用方必须已按「用户 → 提交」的顺序持有行锁
 *    （确认流程如此；独立 `settle` 由上面的包装先锁用户行）。
 *    ⚠️ 不自己开事务：否则快照落库成功、奖励/积分失败时无法整体回滚。
 */
export async function settleIn(
  database: Executor,
  userId: number,
  submissionId: string,
): Promise<SettleResult | null> {
  const [row] = await database
    .select()
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), countedAsRecord()))
    .for('update')
    .limit(1)
  if (!row || row.status !== 'scored' || row.score === null) return null
  // ⚠️ 已经结算过（cookies_earned 有值）→ 直接退出。
  //    合法的 0 也会写 0，所以判据是 null 而不是 falsy。
  if (row.cookiesEarned !== null) return null

  const score = Number(row.score)

  // ⚠️ streak 的「读之前」必须在 recordReadIn 之前取 —— 它对坚持不懈的跨档判定是必需的
  const [before] = await database
    .select({ streakDays: users.streakDays })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const streakBefore = before?.streakDays ?? 0

  // ---- ① streak：只算天数（⚠️ 解冻卡已作废；断档改成花饼干补签 / 整段修复，见 prd §7.8）----
  const read = await recordReadIn(database, userId, dayKey(row.createdAt))

  // ---- ② 饼干 / 积分：历史最好分**排除本次提交**；逐词分按原句词位对齐 ----
  const [bestSentence, snapshot, points] = await Promise.all([
    highestInSentence(userId, row.articleId, submissionId, database),
    arenaSnapshot(row.articleId, submissionId, database),
    computeReadingPointsOf({
      score,
      articleId: row.articleId,
      wordScores: parseWordScoresOf(row.wordScores),
    }, database),
  ])
  /**
   * ⭐ 饼干（用户 2026-12-29 定）：`round(本次句子得分 × 0.01)` 为基础，
   *    只有新句首次 / 重读严格超过前高（最佳战绩）才发；难度 / 连战 / 名次 / 单词数都不参与。
   */
  const cookies = computeCookies({
    score,
    highestInSentence: bestSentence,
  })
  /**
   * ⭐ 积分（prd §7.6a）：每一次确认的朗读都给 `round(Σ 单词得分/10 × 音节数)`——
   *    不分新句 / 重读 / 是否破前高；不再看句子难度（公式见 shared/points.ts）。
   */

  // ---- ③ 奖励：规则求值（全部走 grantReward）----
  const rewards = await evaluateRewards({
    userId,
    submissionId,
    score,
    streakBefore,
    streakAfter: read.state.streakDays,
    // 提交前的全场最高分（榜单最高分，排除本次）—— 首读时是 0，规则里会跟 75 取大
    sentenceTop: snapshot.length > 0 ? Math.max(...snapshot) : 0,
  }, database)

  // ---- ④ 落库（调用方事务里，一次性、带守卫）----
  const updated = await database
    .update(submissions)
    .set({
      cookiesEarned: cookies.earned,
      cookieMeta: JSON.stringify(cookies.meta),
      pointsEarned: points.earned,
      pointsMeta: JSON.stringify({
        wordCount: points.wordCount,
        syllableCount: points.syllableCount,
      }),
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
  if (Number(affected ?? 0) !== 1) return null

  /**
   * ⭐ 积分入账（只增不减，prd §7.6a）：与快照写在同一事务里，幂等键 = 提交 id。
   *   0 分时 `grantPoints` 不写账本（pointsEarned = 0 的快照照样落下）。
   */
  await grantPoints(database, {
    userId,
    delta: points.earned,
    reason: POINT_REASON.reading,
    refType: 'submission',
    refId: submissionId,
  })

  /**
   * ⚠️⚠️ 这里不直接发饼干：只写 `cookies_earned` 的快照，真正入余额与流水由
   *    `claimCookiesIn` 在同一个确认事务里完成（或由 sweep 补领）。
   *    不要在这里调用 grantCookies，否则会发两次。
   */

  return {
    streakDays: read.state.streakDays,
    streakBest: read.state.streakBest,
    streakCounted: read.counted,
    streakDelta: read.delta,
    cookies: {
      earned: cookies.earned,
      base: cookies.base,
      isBest: cookies.isBest,
    },
    points,
    rewards,
  }
}
