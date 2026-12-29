import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')

const RULE = read('./record-rule.ts')
const SCORING = read('./scoring.ts')
const CONFIRM = read('./confirm.ts')
const SETTLE = read('./settle.ts')
const PARTICIPATIONS = read('./participations.ts')

/** 出分只写成绩单，确认才提交战果（用户 2026-12-18 定） */
const FINALIZE = SCORING.slice(SCORING.indexOf('export async function finalizeScored'), SCORING.indexOf('export async function runScoring'))

describe('两阶段结算 · 出分 ≠ 提交战果', () => {
  it('⭐⭐ 「算不算战绩」的唯一判据改回 confirmed_at（确认才算数）', () => {
    expect(RULE).toContain('isNotNull(submissions.confirmedAt)')
    expect(RULE).not.toContain("eq(submissions.status, 'scored')")
  })

  it('⭐⭐ 出分的 finalizeScored 不再结算 / 不再更新 participation（best、榜单、饼干、连战都不动）', () => {
    expect(FINALIZE).not.toContain('await settle(')
    expect(FINALIZE).not.toContain('await syncParticipation(')
    expect(FINALIZE).not.toContain('recordRead(')
    /** scoring 里也不再 import settle（失败收尾仍可 sync，所以只断 settle 的引用） */
    expect(SCORING).not.toContain("from './settle'")
  })

  it('⭐⭐ 确认在同一个事务里按顺序写 confirmed_at → 结算 → 领饼干 → 重建参与记录', () => {
    const mark = CONFIRM.indexOf('confirmedAt: new Date()')
    const settleAt = CONFIRM.indexOf('await settleIn(tx, userId, submissionId)')
    const claim = CONFIRM.indexOf('await claimCookiesIn(tx, userId, submissionId)')
    const sync = CONFIRM.indexOf('await syncParticipation(userId, row.articleId, tx)')
    expect(mark).toBeGreaterThan(-1)
    expect(settleAt).toBeGreaterThan(mark)
    expect(claim).toBeGreaterThan(settleAt)
    expect(sync).toBeGreaterThan(claim)
  })

  it('⭐⭐ 确认全程一个数据库事务：用户/提交/参与行按序加锁，不再用 freshConfirm 决定整笔是否生效', () => {
    expect(CONFIRM).toContain('const result = await db.transaction(async (tx): Promise<TxOutcome | null> => {')
    expect(CONFIRM).not.toContain('freshConfirm')
    expect(CONFIRM).toContain(".from(users)\n      .where(eq(users.id, userId))\n      .for('update')")
    expect(CONFIRM).toContain(".from(submissions)\n      .where(and(eq(submissions.id, submissionId), eq(submissions.userId, userId)))\n      .for('update')")
    expect(CONFIRM).toContain(".from(participations)\n      .where(and(eq(participations.userId, userId), eq(participations.articleId, row.articleId)))\n      .for('update')")
    expect(CONFIRM).toContain('const recovering = wasConfirmed && pendingRef === submissionId')
    expect(CONFIRM).toContain('const needsDerivedWrites = !wasConfirmed || recovering')
  })

  it('⭐ 语音清理在事务提交后做且失败不拖垮确认；清理本身才允许吞错', () => {
    const txStart = CONFIRM.indexOf('await db.transaction(async (tx)')
    const txEnd = CONFIRM.indexOf('if (!result) return null')
    const purge = CONFIRM.indexOf('await purgeSupersededAudio(userId, articleId)')
    expect(txStart).toBeGreaterThan(-1)
    expect(txEnd).toBeGreaterThan(txStart)
    expect(purge).toBeGreaterThan(txEnd)
    expect(CONFIRM).toContain("[confirm] 语音清理失败（确认已提交，留待下次补偿）")
  })

  it('⭐⭐ 薄弱词恢复只按已确认提交重算；用户单词统计失败必须抛出并回滚整笔确认', () => {
    const statsStart = PARTICIPATIONS.indexOf('export async function recordConfirmationStats')
    const nextExport = PARTICIPATIONS.indexOf('\nexport ', statsStart + 10)
    const stats = PARTICIPATIONS.slice(statsStart, nextExport === -1 ? undefined : nextExport)
    expect(stats).toContain('wordStatsMode:')
    expect(stats).toContain('rebuildWordStatsForUser(userId, database)')
    expect(stats).not.toContain('wordStats:')
    expect(stats).not.toContain('errorStats:')
    expect(stats).not.toContain('console.warn')
    expect(CONFIRM).toContain('countedAsRecord()')
    expect(CONFIRM).toContain("wordStatsMode: wasConfirmed ? 'rebuild' : 'increment'")
    expect(CONFIRM).toContain('await refreshUserLevel(userId, tx)')
  })

  it('⭐⭐ settle 只认已确认；连战在确认时结算，但日期仍取提交那一刻 created_at', () => {
    expect(SETTLE).toContain('countedAsRecord()')
    expect(SETTLE).toContain('recordReadIn(database, userId, dayKey(row.createdAt))')
    expect(SETTLE).not.toContain('dayKey(row.confirmedAt')
  })

  it('⭐⭐ participation：attempts 与 best / 成绩聚合都只算已确认；firstAt/lastAt 保留出分时刻供排序', () => {
    expect(PARTICIPATIONS).toContain('allScoredOf(userId, articleId)')
    expect(PARTICIPATIONS).toContain('where(scoredOf(userId, articleId))')
    const compute = PARTICIPATIONS.slice(
      PARTICIPATIONS.indexOf('async function computeParticipation('),
      PARTICIPATIONS.indexOf('/** 幂等写一行 */'),
    )
    expect(compute).toContain('attempts: count()')
    expect(compute).toContain('Number(agg.attempts ?? 0) === 0')
    expect(compute).toContain('attempts: Number(agg.attempts)')
    expect(compute).not.toContain('attempts: Number(attemptsAgg.attempts)')
    expect(PARTICIPATIONS).toContain(
      "submissions.status} = 'scored' and ${countedAsRecord()})",
    )
    /** 未确认行的 bestSubmissionId 仍是 null（confirmedParticipation 把榜单排除掉） */
    expect(PARTICIPATIONS).toContain('bestSubmissionId: null')
  })
})
