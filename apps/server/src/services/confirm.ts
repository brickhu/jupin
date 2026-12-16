import { and, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm'

import { getStorage } from '../storage'
import { db } from '../db'
import { participations, submissions } from '../db/schema'
import { claimCookies, readCookies } from './cookies'
import { applyConfirmation, recordConfirmationStats, syncParticipation } from './participations'
import { getBestExcluding, getRank } from './leaderboard'
import { readStreakView } from './streak'
import { mergeWeakPoints, weakPointsOf } from './weak-points'
import type { CookieView, StreakView, WeakPoint, WordScore } from '@jushuo/shared'

/**
 * ⭐⭐ **确认 —— 唯一真正的结算**（prd §7.2，用户 2026-10 定）。
 *
 * ## 为什么要有它
 *
 * 出分之后用户可以**忽略那个面板**（甚至关掉小程序）。那时这一把**不该算进战绩** ——
 * 所以「出分」与「算数」必须是两个时刻，中间那一步就是这里：
 *
 *   出分（settle，算好分数 + 饼干快照） ⇒ **用户确认** ⇒ 写 `confirmed_at` ⇒ 参与记录才更新
 *
 * ⚠️⚠️ **参与记录的口径不在这里** —— 判据是 `services/participations.ts` 的 `scoredOf()`
 *    里那一行 `isNotNull(submissions.confirmedAt)`（**只有那一处**）。
 *    本文件只负责"把这一列写上"，然后调那个唯一的写入方。
 *
 * ## 语音文件的生命周期（跟着参与记录走）
 *
 * ⭐ 全站**只保留"当前最高分那一份"语音**：
 *   · 新分 > 前高 ⇒ 它成为参与记录指向的那一份（旧的那份在本次清理里被删）
 *   · 新分 < 前高 ⇒ 它自己那份被删，参与记录不动
 *   ⇒ 两句话其实是同一条规则：**除"当前最好"以外的语音，全部删掉**。
 *
 * ⚠️ **清理只在确认这里发生**（不在出分时、也不在下次提交时）。
 * ⚠️ 用户**永不确认** ⇒ 那次语音**不清理**，状态永久停在 `scored`（prd §7.2 明写）。
 * ⚠️ **不能碰还在 `scoring` 的那些行**：它们的音频正在被引擎读，删了就打完分了。
 * ⚠️ **连战不在这里计入 / 不重算日期**：`recordRead` 只在 settle，日期用
 *    `dayKey(submissions.created_at)`。隔天确认昨天的待确认成绩时 last_read_date 仍是昨天，
 *    返回的 `streak.readToday` 为 false —— 客户端不能把它当"今天连战"弹屏。
 */

/** 这一列只表达"确认"，不表达"领饼干" —— 但两者是同一个用户动作，所以出口一起给 */
export interface ConfirmOutcome {
  /** 这一次真的把"确认"落库了吗（false = 还没出分） */
  confirmed: boolean
  /** ⭐ 这一把**被采纳**了吗（分 ≥ 前高）—— 采纳才换分数/明细/录音（诊断 + 端侧文案） */
  adopted: boolean
  /** 这一次真的发了多少饼干（重复确认是 0，见 claimCookies 的说明） */
  claimed: number
  cookies: CookieView
  /** ⭐ 确认后的最新连战状态（服务端权威） */
  streak: StreakView
  /** ⭐ 确认后的当前名次与同句参与人数（与 getRank 同口径；拿不到就是 0） */
  rank: number
  participantCount: number
  /** 顺手清掉了几份语音（诊断用） */
  audioPurged: number
}

/**
 * 确认一把提交。
 *
 * ⭐ **幂等**：重复确认不会重复记账、不会刷新 `confirmed_at`、不会再发饼干。
 *
 * ⚠️ 不属于本人的一律当**不存在**（返回 null，路由回 404）——
 *    与状态接口同一条：不区分 403/404，那会泄露 id 是否存在。
 */
export async function confirmSubmission(
  userId: number,
  submissionId: string,
): Promise<ConfirmOutcome | null> {
  const [row] = await db
    .select({
      id: submissions.id,
      articleId: submissions.articleId,
      status: submissions.status,
      /** ⭐ 采纳与否看它（见 ③） */
      score: submissions.score,
      /** ⭐ 薄弱词的事实来源 */
      wordScores: submissions.wordScores,
      /** ⭐ 被采纳时要搬到档案上的三样 */
      scoreParts: submissions.scoreParts,
      audioKey: submissions.audioKey,
      audioUrl: submissions.audioUrl,
      audioDurationMs: submissions.audioDurationMs,
    })
    .from(submissions)
    .where(and(eq(submissions.id, submissionId), eq(submissions.userId, userId)))
    .limit(1)

  if (!row) return null

  /**
   * ① 饼干：沿用现有实现（读结算时落下的快照 + 查重）。
   * ⚠️ 顺序在"标记确认"**之前**不是必需的（快照与参与记录无关），
   *    但放前面更贴合语义：确认这个动作本来就包含"把这一把的奖励入账"。
   */
  const granted = await claimCookies(userId, submissionId)

  // ② 还没出分 ⇒ 没有可确认的东西（饼干那边也已经返回 0）
  if (row.status !== 'scored') {
    const currentRank = await getRank(row.articleId, userId)
    return {
      confirmed: false,
      adopted: false,
      claimed: granted?.claimed ?? 0,
      cookies: granted?.cookies ?? (await readCookiesOnly(userId)),
      streak: await readStreakView(userId),
      rank: currentRank.rank,
      participantCount: currentRank.participantCount,
      audioPurged: 0,
    }
  }

  /**
   * ③ ⭐⭐ **采纳与否 —— 拿"已出分的最高前高"比**（判据见 record-rule.ts）。
   *
   * ⚠️ 前高与战绩同一口径：**出分即算数**（不再要求确认过）——
   *    拿一个不同口径的分当参照，就会出现"明明超越了却显示没超越"。
   * ⚠️ **`≥` 就算采纳**：等于也换 —— 同分但这次明细/录音更能代表当下。
   */
  const score = row.score === null ? null : Number(row.score)
  const previousBest = await getBestExcluding(row.articleId, userId, submissionId)
  const adopted = score !== null && (previousBest === null || score >= previousBest)

  /**
   * ④ 标记确认。
   * ⚠️ `confirmed_at IS NULL` 这个条件让它**幂等** —— 重复确认不会把时间往后推
   *    （"第一次确认为准"，与 claim 的重复领取同口径）。
   */
  const marked = await db
    .update(submissions)
    .set({ confirmedAt: new Date() })
    .where(and(eq(submissions.id, submissionId), isNull(submissions.confirmedAt)))
  /** ⚠️ 只有**本次真的标记成功**才累加统计 —— 否则重复确认会把同一份成绩单算两次 */
  const freshConfirm = Number((marked as unknown as { affectedRows?: number })?.affectedRows ?? 0) > 0

  /**
   * ⑤ **薄弱词汇累计**：`新的 = 老的 + 这份成绩单的`（合并，不是覆盖）。
   * ⚠️ 读老值要在写之前（同一个事务之外读一次即可 —— 这个用户在这一句上的确认是串行的：
   *    他自己点，而且每次都以 submissionId 为单位）。
   */
  const [old] = await db
    .select({ weakPoints: participations.weakPoints })
    .from(participations)
    .where(and(eq(participations.userId, userId), eq(participations.articleId, row.articleId)))
    .limit(1)
  const added = weakPointsOf(parseWordScores(row.wordScores))
  const weakPoints = mergeWeakPoints((old?.weakPoints ?? []) as WeakPoint[], added)

  /**
   * ⑥ 参与记录的**派生列** —— 唯一写入方（services/participations.ts）。
   * ⚠️ 必须在 ④ **之后**：确认会改掉"待确认指针"（`pending_submission_id` 是读时派生）。
   * ⚠️ 它**只写派生列**（见 upsertOne），所以碰不到下面那些"算不出来的状态"。
   */
  await syncParticipation(userId, row.articleId)

  /**
   * ⑦ **竞技档案的状态列**（prd §7.2）：
   *   · 被采纳 ⇒ **分数明细 / 录音换成这一份**（分数本身由 ⑥ 的聚合给出）
   *   · 没采纳 ⇒ 这三样**都不动**（只进不退）
   *   · **两条路都要**：薄弱词累计
   *     （"待确认指针"是**读时派生**的 —— 这一步把它标成确认之后，它自然就不再是那条）
   */
  await applyConfirmation({
    userId,
    articleId: row.articleId,
    weakPoints,
    adopted,
    scoreParts: row.scoreParts,
    audioKey: row.audioKey,
    audioUrl: row.audioUrl,
    audioDurationMs: row.audioDurationMs,
  })

  /**
   * ⑦.5 ⭐ **词汇积分表 / 错误分布 / 名次快照**（用户 2026-12-03 定）：
   *   · wordStats：按词形累加 `sum += score, count += 1`（读时 avg = sum/count）；
   *   · errorStats：按音素累加读错次数（`badPhones` 每个 +1）；
   *   · lastRank：确认那一刻的名次与人数（用来算「距上次参与名次变化」）；
   *   · 顺手把 `pendingSubmissionId` 清掉、`status` 转 confirmed（三态从此进「已参与」）。
   */
  if (freshConfirm) await recordConfirmationStats(userId, row.articleId, parseWordScores(row.wordScores))

  // ⑧ 语音清理：只留参与记录指着的那一份（没被采纳的那份就在这里删）
  const audioPurged = await purgeSupersededAudio(userId, row.articleId)

  /** ⑨ 排名提示要显示的名次 / 人数：重算后的当前值，与榜单同一条 getRank 口径 */
  const currentRank = await getRank(row.articleId, userId)

  return {
    confirmed: true,
    adopted,
    claimed: granted?.claimed ?? 0,
    cookies: granted?.cookies ?? (await readCookiesOnly(userId)),
    streak: await readStreakView(userId),
    rank: currentRank.rank,
    participantCount: currentRank.participantCount,
    audioPurged,
  }
}

/** `submissions.word_scores` 是 JSON 文本；脏数据当空（一条坏行不该让确认失败） */
function parseWordScores(text: string | null): WordScore[] {
  if (!text) return []
  try {
    const v = JSON.parse(text) as unknown
    return Array.isArray(v) ? (v as WordScore[]) : []
  } catch {
    return []
  }
}

/** 兜底读一次余额（granted 为空时才会走到；正常路径用不到）。
 *  ⚠️ 静态导入而不是动态 import：cookies.ts 不反向依赖本文件，没有环。 */
async function readCookiesOnly(userId: number): Promise<CookieView> {
  return readCookies(userId)
}

/**
 * ⭐ 语音清理：**保留"当前参与记录指向的那一份" + 所有未确认的**。
 *
 * 规则（用户 2026-12-08）：
 *   · 用户**手工确认之前**，录音与 submission 都保留（那是待确认状态的证据）；
 *   · 确认之后，**分值低的那条**（不在 `best_submission_id` 里的、已确认的）录音删掉。
 * ⚠️ 判据是参与记录上的 `best_submission_id` —— "有没有超越前高"不需要在这里再判一次。
 * ⚠️⚠️ **排除 `scoring` 的行**：那些音频正在被引擎读，删了就打不出分了。
 * ⚠️ 删文件失败**不抛**（记 warn 继续）：清理是省存储的卫生动作，
 *    不该让一次已经成立的确认变成 500。
 * ⚠️ 就算文件删失败，也要把 `audio_key` 置空 —— 否则下一轮还会去删一次、
 *    而且界面上会留一个**指向已删文件**的播放按钮（那比没有更糟）。
 */
async function purgeSupersededAudio(userId: number, articleId: string): Promise<number> {
  const [p] = await db
    .select({ best: participations.bestSubmissionId })
    .from(participations)
    .where(and(eq(participations.userId, userId), eq(participations.articleId, articleId)))
    .limit(1)

  // 还没有参与记录（这一把没出分 / 没确认）⇒ 没有"该留哪一份"的依据，什么都不删
  if (!p?.best) return 0

  const losers = await db
    .select({ id: submissions.id, audioKey: submissions.audioKey })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, userId),
        eq(submissions.articleId, articleId),
        isNotNull(submissions.audioKey),
        ne(submissions.id, p.best),
        // ⚠️ **未确认的不清**：还在等用户手工确认，录音要留着
        isNotNull(submissions.confirmedAt),
        // ⚠️ 只清**终结态**的：scoring 的音频正在被引擎读
        inArray(submissions.status, ['scored', 'failed']),
      ),
    )

  if (losers.length === 0) return 0

  const storage = getStorage()
  let purged = 0
  for (const row of losers) {
    try {
      if (row.audioKey) await storage.remove(row.audioKey)
      purged += 1
    } catch (err) {
      console.warn(
        '[confirm] 语音没删掉（继续）id=' + row.id + '：' + (err as Error).message,
      )
    }
    // ⚠️ 不论删没删成功都置空：留着它等于留一个指向已删文件的播放按钮
    await db
      .update(submissions)
      .set({ audioKey: null, audioUrl: null })
      .where(eq(submissions.id, row.id))
  }
  return purged
}
