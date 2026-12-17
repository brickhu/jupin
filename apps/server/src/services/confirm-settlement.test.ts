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

  it('⭐⭐ 确认的顺序：写 confirmed_at → settle（饼干/连战）→ 发饼干 → 重算 participation', () => {
    const mark = CONFIRM.indexOf('confirmedAt: new Date()')
    const settleAt = CONFIRM.indexOf('await settle(userId, submissionId)')
    const claim = CONFIRM.indexOf('await claimCookies(userId, submissionId)')
    const sync = CONFIRM.indexOf('await syncParticipation(userId, row.articleId)')
    expect(mark).toBeGreaterThan(-1)
    expect(settleAt).toBeGreaterThan(mark)
    expect(claim).toBeGreaterThan(settleAt)
    expect(sync).toBeGreaterThan(claim)
  })

  it('⭐ freshConfirm 必须读 drizzle 返回数组里的 affectedRows（否则确认后不会清待确认）', () => {
    expect(CONFIRM).toContain('(marked as unknown as [{ affectedRows?: number }])[0]?.affectedRows')
  })

  it('⭐⭐ settle 只认已确认；连战在确认时结算，但日期仍取提交那一刻 created_at', () => {
    expect(SETTLE).toContain('countedAsRecord()')
    expect(SETTLE).toContain('recordRead(userId, dayKey(row.createdAt))')
    expect(SETTLE).not.toContain('dayKey(row.confirmedAt')
  })

  it('⭐⭐ participation：attempts 含所有出分提交（出分 +1），best / 成绩聚合只算确认', () => {
    expect(PARTICIPATIONS).toContain('allScoredOf(userId, articleId)')
    expect(PARTICIPATIONS).toContain('where(scoredOf(userId, articleId))')
    /** 未确认行的 bestSubmissionId 仍是 null（confirmedParticipation 把榜单排除掉） */
    expect(PARTICIPATIONS).toContain('bestSubmissionId: null')
  })
})
