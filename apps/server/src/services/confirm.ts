import { and, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm'

import { getStorage } from '../storage'
import { db } from '../db'
import { participations, submissions, users } from '../db/schema'
import { claimCookiesIn, readCookies } from './cookies'
import { applyConfirmation, recordConfirmationStats, syncParticipation } from './participations'
import { getBestExcluding, getParticipationAtRank, getRank } from './leaderboard'
import { dispatchNotification } from './notifications'
import { readPoints } from './points'
import { countedAsRecord } from './record-rule'
import { settleIn } from './settle'
import { readStreakView } from './streak'
import { refreshUserLevel } from './user-level'
import { mergeWeakPoints, weakPointsOf } from './weak-points'
import type { CookieView, PointsAwardView, StreakView, WeakPoint, WordScore } from '@jushuo/shared'

/**
 * ⭐⭐ **确认 —— 唯一真正的结算**（prd §7.2，用户 2026-12-18 定：出分和提交战果拆开）。
 *
 * 出分只写成绩单 + `participations.pending_submission_id` 指针；用户点「更新最佳」或
 * 「保留最佳」都会走到这里：
 *   同一数据库事务内：写 `confirmed_at` → settle 算饼干 / 连战 / 奖励 → 领饼干 →
 *   重算参与记录（分数 ≥ 已确认前高才替换最佳）→ 薄弱词 / 统计 / 等级 →
 *   仅当待确认指针仍指向本条时清空。语音清理在事务提交后做。
 *
 * ⚠️⚠️ **参与记录的口径不在这里** —— 判据是 `services/record-rule.ts` 的
 *    `countedAsRecord()`（`confirmed_at IS NOT NULL`，**只有那一处**）。
 *
 * ## 语音文件的生命周期（跟着参与记录走）
 *
 * ⭐ 全站**只保留"当前最高分那一份"语音**：
 *   · 新分 ≥ 前高 ⇒ 它成为参与记录指向的那一份（旧的那份在本次清理里被删）
 *   · 新分 < 前高 ⇒ 它自己那份被删，参与记录不动
 *   ⇒ 两句话其实是同一条规则：**除"当前最好"以外的语音，全部删掉**。
 *
 * ⚠️ **清理只在确认这里发生**（不在出分时、也不在下次提交时）。
 * ⚠️ 用户**永不确认** ⇒ 那次语音**不清理**，状态永久停在 `scored`（不算战绩）。
 * ⚠️ **不能碰还在 `scoring` 的那些行**：它们的音频正在被引擎读，删了就打完分了。
 * ⚠️ **连战在确认这里结算**（通过 settle 的 recordRead）；但归属日期用
 *    `dayKey(submissions.created_at)` —— 提交那一刻的北京时间自然日，不是确认日。
 *    隔天确认昨天的待确认成绩时 last_read_date 仍是昨天，返回的 `streak.readToday`
 *    为 false —— 客户端不能把它当"今天连战"弹屏。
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
  /** ⭐ 这一把的积分快照 + 当前积分总数（prd §7.6a；重复确认不会多涨） */
  points: PointsAwardView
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
  type TxOutcome = Omit<ConfirmOutcome, 'audioPurged'> & { articleId: string }

  /**
   * ⭐⭐ **一笔确认 = 一个数据库事务**。
   *
   * 先锁用户行，再锁这条 submission，再锁该用户×该句的参与行；之后的结算、积分、
   * 饼干入账、参与重建、薄弱词/统计/等级全部用同一个 `tx`。中间任何一步抛错都整体
   * 回滚（包括 `confirmed_at`），客户端拿 5xx 后重试即可从干净状态再执行一次。
   *
   * ⚠️ 不再用 `confirmed_at` 的 AFFECTED ROWS 作为唯一执行门：
   *    · 首次确认（`confirmedAt === null`）照常完整执行；
   *    · 若已确认但参与行的 pending 指针仍指向本条（旧版本中断留下的半确认状态），
   *      则走恢复：重算薄弱词/参与统计/用户单词统计、刷新等级并清掉本条的 pending；
   *    · 若已确认且 pending 已不是本条，说明上次已完整完成：只读返回值，并对
   *      可能遗留的结算/饼干领取做幂等补跑，不再累加统计或刷新名次。
   */
  const result = await db.transaction(async (tx): Promise<TxOutcome | null> => {
    /** 锁用户：同一用户的确认操作串行；与扣能量/补签的锁顺序一致（users 在前）。 */
    const [lockedUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
      .limit(1)
    if (!lockedUser) return null

    const [row] = await tx
      .select({
        id: submissions.id,
        articleId: submissions.articleId,
        status: submissions.status,
        score: submissions.score,
        wordScores: submissions.wordScores,
        scoreParts: submissions.scoreParts,
        audioUrl: submissions.audioUrl,
        audioDurationMs: submissions.audioDurationMs,
        confirmedAt: submissions.confirmedAt,
      })
      .from(submissions)
      .where(and(eq(submissions.id, submissionId), eq(submissions.userId, userId)))
      .for('update')
      .limit(1)

    if (!row) return null

    // ① 还没出分 ⇒ 没有可确认的东西
    if (row.status !== 'scored') {
      const currentRank = await getRank(row.articleId, userId, tx)
      return {
        confirmed: false,
        adopted: false,
        claimed: 0,
        cookies: await readCookies(userId, tx),
        points: { earned: 0, total: await readPoints(userId, tx) },
        streak: await readStreakView(userId, undefined, tx),
        rank: currentRank.rank,
        participantCount: currentRank.participantCount,
        articleId: row.articleId,
      }
    }

    /**
     * ② ⭐⭐ **采纳与否 —— 拿"已确认的最高前高"比**（判据见 record-rule.ts）。
     *  `≥` 就算采纳：等于也换，同分但这次明细/录音更能代表当下。
     */
    const score = row.score === null ? null : Number(row.score)
    const previousBest = await getBestExcluding(row.articleId, userId, submissionId, tx)
    const adopted = score !== null && (previousBest === null || score >= previousBest)
    const wasConfirmed = row.confirmedAt !== null

    /**
     * ④ 标记确认（锁定后再写）。已有 confirmed_at 的重试不刷新确认时间。
     */
    if (!wasConfirmed) {
      const marked = await tx
        .update(submissions)
        .set({ confirmedAt: new Date() })
        .where(
          and(
            eq(submissions.id, submissionId),
            eq(submissions.userId, userId),
            isNull(submissions.confirmedAt),
          ),
        )
      const affected = Number((marked as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0)
      if (affected !== 1) throw new Error('确认写入冲突：提交状态在锁内发生变化')
    }

    /**
     * 参与行也锁住，用来判断这次是“首次确认 / 旧版半确认恢复 / 已完整完成的重试”。
     * 新提交到来时 ensurePendingParticipation 会把 pending 指针换成新的提交；
     * 因此这里不能无条件清空它。
     */
    const [participation] = await tx
      .select({ pendingSubmissionId: participations.pendingSubmissionId })
      .from(participations)
      .where(and(eq(participations.userId, userId), eq(participations.articleId, row.articleId)))
      .for('update')
      .limit(1)
    const pendingRef = participation?.pendingSubmissionId ?? null
    const recovering = wasConfirmed && pendingRef === submissionId
    const needsDerivedWrites = !wasConfirmed || recovering

    /**
     * ④.5–④.6 结算 + 饼干入账，始终幂等补跑。
     * 必须在写 confirmed_at 之后：`settleIn` 的判据是 confirmed_at 非空。
     */
    await settleIn(tx, userId, submissionId)
    const granted = await claimCookiesIn(tx, userId, submissionId)

    /**
     * ⑤–⑦.5 只有首次确认或旧版 half-confirm 恢复才写派生结果。
     * 旧版可能已经算过一部分统计，所以恢复时上下文都从已确认提交重算（幂等）。
     */
    if (needsDerivedWrites) {
      const confirmedRows = await tx
        .select({ wordScores: submissions.wordScores })
        .from(submissions)
        .where(
          and(
            eq(submissions.userId, userId),
            eq(submissions.articleId, row.articleId),
            eq(submissions.status, 'scored'),
            countedAsRecord(),
          ),
        )
      let weakPoints: WeakPoint[] = []
      for (const confirmedRow of confirmedRows) {
        weakPoints = mergeWeakPoints(weakPoints, weakPointsOf(parseWordScores(confirmedRow.wordScores)))
      }

      // 参与记录的派生列（唯一写入方）；它在同一事务里读取刚写入的 confirmed_at。
      const rankBefore = await getRank(row.articleId, userId, tx)
      await syncParticipation(userId, row.articleId, tx)

      await applyConfirmation(
        {
          userId,
          articleId: row.articleId,
          weakPoints,
          adopted,
          scoreParts: row.scoreParts,
          audioUrl: row.audioUrl,
          audioDurationMs: row.audioDurationMs,
        },
        tx,
      )

      await recordConfirmationStats(tx, userId, row.articleId, parseWordScores(row.wordScores), {
        wordStatsMode: wasConfirmed ? 'rebuild' : 'increment',
        snapshotRank: true,
        clearPendingFor: submissionId,
      })

      await refreshUserLevel(userId, tx)

      /**
       * ⭐ 反超通知（prd §7.13 `overtake`）：本次确认让本人名次变好时，
       *    通知被顶掉新名次的那一个人（他此刻正好排在新名次的后面一位）。
       * ⚠️ 只发给新名次 + 1 的那一位，不群发所有被越过的人；分数更低 / 名次不变不发。
       * ⚠️ `targetKey = submissionId`：每次新的反超（新的确认提交）都能再通知；
       *    同一提交的重复确认 / 恢复被唯一键幂等挡住。
       */
      const rankAfter = await getRank(row.articleId, userId, tx)
      const improved = rankAfter.rank > 0 && (rankBefore.rank === 0 || rankAfter.rank < rankBefore.rank)
      if (improved) {
        const overtaken = await getParticipationAtRank(row.articleId, rankAfter.rank + 1, tx)
        if (overtaken && overtaken.userId !== userId) {
          await dispatchNotification({
            kind: 'overtake',
            actorId: userId,
            recipientIds: [overtaken.userId],
            articleId: row.articleId,
            targetKey: submissionId,
            rank: rankAfter.rank + 1,
            tx,
          })
        }
      }
    }

    // ⑨ 返回事务内读到的权威结果（提交后再写回响应）
    const [pointsRow] = await tx
      .select({ earned: submissions.pointsEarned })
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .limit(1)
    const currentRank = await getRank(row.articleId, userId, tx)
    const points: PointsAwardView = {
      earned: Number(pointsRow?.earned ?? 0),
      total: await readPoints(userId, tx),
    }

    return {
      confirmed: true,
      adopted,
      claimed: granted?.claimed ?? 0,
      cookies: granted?.cookies ?? (await readCookies(userId, tx)),
      points,
      streak: await readStreakView(userId, undefined, tx),
      rank: currentRank.rank,
      participantCount: currentRank.participantCount,
      articleId: row.articleId,
    }
  })

  if (!result) return null

  /**
   * ⑧ 语音清理：只清已确认且非当前最佳的那几份。**在事务提交后做**——文件删除
   * 不可回滚；失败不能把已提交的确认变成 500，留给下一次确认/运维清理。
   */
  const { articleId, ...outcome } = result
  let audioPurged = 0
  if (outcome.confirmed) {
    try {
      audioPurged = await purgeSupersededAudio(userId, articleId)
    } catch (err) {
      console.warn('[confirm] 语音清理失败（确认已提交，留待下次补偿）：' + (err as Error).message)
    }
  }

  return { ...outcome, audioPurged }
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
