import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm'

import { db } from '../db'
import { cookieLedger, submissions, users } from '../db/schema'
import { claimCookiesIn } from './cookies'
import { markScoringFailed, purgeFailedSubmissions } from './scoring'
import { settleIn } from './settle'
import { countedAsRecord } from './record-rule'

/**
 * ⭐⭐ **与请求无关的兜底清扫**（2026-09 加，修的是两个"永久性"缺陷）。
 *
 * ⚠️⚠️ 为什么必须有它 —— 这套设计的两个洞都不在"某次请求出错"，而在**没人来问**：
 *
 *   ① **悬空的 `scoring` 行**：心跳判死与接管（claimStaleScoring）只在**有入站轮询**时发生。
 *      而提交是 `void runScoring()` 后台跑的（受理请求早就 202 返回了）——用户提交完
 *      就退出小程序、容器又被缩容回收，这条行就**永远停在 scoring**：
 *      那 2 点能量从此既不全扣也不退回（实扣在受理时已经发生，退回只在打分失败时走）。
 *      "我的挑战"里它也永远显示「还在检测中」。
 *
 *   ② **已确认但没结算 / 结算了但没领饼干**：`settle` 只写应得快照，真正入余额
 *      由同一确认事务里的 `claimCookiesIn` 完成。旧版本里两个动作不是原子的，
 *      进程死在中间（或 DB 抖一下）⇒ 分数看得见、能量也扣了，但 streak / 饼干
 *      **漏发且永不补**，或只写了 `cookies_earned` 却没进 `cookie_ledger` / 余额。
 *      这里既补“未结算”，也补“已结算但缺少 conquer 流水”的提交。
 *
 * ⚠️ 触发方式：**惰性**（进程启动时一次 + 用户读自己的数据时按节流跑一次），
 *    不引入定时器 —— 云托管上进程随时会被回收，常驻定时器本来就不可靠。
 * ⚠️ 两个动作都是幂等的：
 *    · 判失败带 `status='scoring'` 条件（只有一个并发的清扫者能改成功）；
 *    · 释放能量按 (reason, refType, refId) 唯一键去重（services/energy.ts）；
 *    · 补结算 + 补领在同一条用户锁事务里复用 `settleIn` / `claimCookiesIn`，两者都幂等。
 */

/** 心跳停多久算"这个打分进程已经死了" —— 必须**大于** scoring.ts 的接管阈值（30 秒） */
const STALE_MS = 3 * 60_000

/** 一次最多处理几条：这是兜底，不该在请求路径上做大批量操作 */
const MAX_PER_SWEEP = 20

/** 同一次清扫的节流（毫秒）—— 免得每个请求都去查一遍 */
const THROTTLE_MS = 60_000
let lastSweepAt = 0

export interface SweepResult {
  /** 判失败并退能量的条数 */
  failed: number
  /** 补跑结算的条数 */
  resettled: number
  /** 补领成功饼干的提交条数（不是饼干数） */
  claimed: number
  /** 清掉的「无效提交」行数（见 ③） */
  purged: number
}

/**
 * ⭐ **无效提交的行保留多久**（2026-12-04 定）。
 *
 * 为什么不是"判无效就删"：无效是在**异步评分**里才判出来的，
 * 而客户端要靠行上的 `failReason` 拿到错误码（决定提示语）。删早了它就只能拿到 404。
 *
 * 为什么是 1 小时：客户端拿到失败后**立刻停止轮询**并清掉本地录音，
 * 真正需要这条行的窗口只有**几秒**。1 小时是给"断网/切后台回来再问一次"留的余量。
 * ⚠️ 超过这个窗口它就不再是"记录"，而是一条没人能读到的垃圾行 ——
 *    还会让「我的挑战」这类按时间倒序的查询多扫一堆废数据。
 */
const FAILED_TTL_MS = 60 * 60 * 1000

/**
 * 跑一次兜底清扫。
 *
 * @param force true = 跳过节流（进程启动时用）
 */
export async function sweepStaleSubmissions(force = false): Promise<SweepResult> {
  const now = Date.now()
  if (!force && now - lastSweepAt < THROTTLE_MS) {
    return { failed: 0, resettled: 0, claimed: 0, purged: 0 }
  }
  lastSweepAt = now

  const result: SweepResult = { failed: 0, resettled: 0, claimed: 0, purged: 0 }
  const staleBefore = new Date(now - STALE_MS)

  /**
   * ---- ① 悬空的 scoring：判失败 + 退能量 ----
   * ⚠️ 只用 `markScoringFailed` 一个入口：它内部就走 `fail()`，
   *    而 `fail()` 里**已经**做了「退能量 + 删音频」（幂等键是 submissionId）。
   *    ⚠️ 别在这里再写一次"退能量"：那是同一件事的第二份实现，
   *      两份一旦分叉就会变成"判了失败却没退钱"或"退了两次"
   *      （这句刻意不写那个函数名 —— services/sweep-guard.test.ts 按函数名搜源码，
   *        写在注释里会让那条守卫误报，而误报的守卫最后会被人关掉）。
   * ⚠️ 与 claimStaleScoring 的分工：那个是"**重跑**一次"（用户还在等、越早出分越好），
   *    这个是"**放弃**并退钱"（几十秒没人问过、心跳早停 —— 重跑的价值低于让用户重录）。
   */
  try {
    const stuck = await db
      .select({ id: submissions.id, userId: submissions.userId })
      .from(submissions)
      .where(
        and(
          eq(submissions.status, 'scoring'),
          or(isNull(submissions.heartbeatAt), lt(submissions.heartbeatAt, staleBefore)),
        ),
      )
      .limit(MAX_PER_SWEEP)

    for (const row of stuck) {
      // ⚠️ 内部的 UPDATE 带 `status='scoring'` 条件 ⇒ 并发清扫/接管只有一个生效；
      //    没生效的那个也不会重复退能量（退能量的幂等键就是 submissionId）。
      await markScoringFailed(row.id, '打分中断了，请重录一次')
      result.failed++
      console.log('[sweep] 悬空打分判失败并退能量 id=' + row.id + ' user=' + row.userId)
    }
  } catch (err) {
    // ⚠️ 兜底清扫**绝不能让请求失败**：它跑在读接口的路径上
    console.warn('[sweep] 清扫悬空打分失败：' + (err as Error).message)
  }

  /**
   * ---- ② 已确认但没结算，或结算了却缺饼干流水：补结算 + 补领 ----
   * ⚠️ 必须带 `countedAsRecord()`（已确认）：还没确认的 submission 只是成绩单，
   *    不能替用户结算成战果（饼干 / 连战等确认后才发）。
   * ⚠️ 必须以 cookie_ledger 里是否已有 conquer 流水判断“领过没有”：
   *    只看 `cookies_earned IS NULL` 会漏掉「结算成功、领取失败」的状态。
   */
  try {
    const needsRepair = await db
      .select({ id: submissions.id, userId: submissions.userId })
      .from(submissions)
      .leftJoin(
        cookieLedger,
        and(
          eq(cookieLedger.userId, submissions.userId),
          eq(cookieLedger.reason, 'conquer'),
          eq(cookieLedger.refType, 'submission'),
          eq(cookieLedger.refId, submissions.id),
        ),
      )
      .where(
        and(
          eq(submissions.status, 'scored'),
          countedAsRecord(),
          // ⚠️ 只补"已经不是刚出分"的那些：正常流程里 settle 就在写分数之后几秒内跑，
          //    不排除刚刚出分的行会让兜底与正常流程抢同一条（虽然 settle 有原子认领，
          //    但少一次无意义的争抢更好）
          lt(submissions.scoredAt, new Date(now - STALE_MS)),
          or(
            isNull(submissions.cookiesEarned),
            and(gt(submissions.cookiesEarned, 0), isNull(cookieLedger.id)),
          ),
        ),
      )
      .orderBy(desc(submissions.scoredAt))
      .limit(MAX_PER_SWEEP)

    for (const row of needsRepair) {
      try {
        const repaired = await repairConfirmedSubmission(row.userId, row.id)
        if (!repaired) continue
        if (repaired.settled) {
          result.resettled++
          console.log('[sweep] 补跑结算 id=' + row.id + ' user=' + row.userId)
        }
        if (repaired.claimed > 0) {
          result.claimed++
          console.log(
            '[sweep] 补领饼干 id=' + row.id + ' user=' + row.userId + ' +' + repaired.claimed,
          )
        }
      } catch (err) {
        // ⚠️ 一条坏数据不能挡住这一批其它人的补偿；下一轮还会再试这条。
        console.warn('[sweep] 补偿提交失败 id=' + row.id + ' user=' + row.userId + '：' + (err as Error).message)
      }
    }
  } catch (err) {
    console.warn('[sweep] 补跑结算失败：' + (err as Error).message)
  }

  /**
   * ---- ③ 清掉过期的「无效提交」行（2026-12-04 定）----
   *
   * 无效（乱读 / 环境太吵 / 内容不符）判出来时**行要先留着** —— 客户端靠它拿错误码；
   * 但留久了就是垃圾：不计参与、不进榜单、没有任何一处会读它。
   * ⚠️ 真正的删除放在 `services/scoring.ts`（submissions 的写入口在那里，
   *    见 domain-write-guard.test.ts 的所有权表）—— 这里只负责"什么时候清"。
   */
  try {
    result.purged = await purgeFailedSubmissions(now - FAILED_TTL_MS)
    if (result.purged > 0) console.log('[sweep] 清掉过期的无效提交 ' + result.purged + ' 条')
  } catch (err) {
    console.warn('[sweep] 清理无效提交失败：' + (err as Error).message)
  }

  return result
}

/**
 * ⭐ 补偿一条已确认的提交：结算与领饼干在**同一个用户锁事务**里完成，
 *    复用的是确认流程同一套 `settleIn` / `claimCookiesIn`，不是第二套算法。
 *
 * @returns null = 用户不存在；否则返回这次是否真的补了结算 / 领到了多少（重复调用都为 0）
 */
export async function repairConfirmedSubmission(
  userId: number,
  submissionId: string,
): Promise<{ settled: boolean; claimed: number } | null> {
  return db.transaction(async (tx) => {
    /** 与 confirm 同锁序：先锁用户，再锁提交/写账本。 */
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
      .limit(1)
    if (!user) return null

    const settled = await settleIn(tx, userId, submissionId)
    const claimed = await claimCookiesIn(tx, userId, submissionId)
    return { settled: settled !== null, claimed: claimed?.claimed ?? 0 }
  })
}
