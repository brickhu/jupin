import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const USER_LIST = read('./user-list.ts')
const SUBMISSION = read('./submission.ts')
const PARTICIPATIONS = read('./participations.ts')
const CONQUEST = read('./conquest.ts')
const USERS_ROUTE = read('../routes/users.ts')
const SHARED = read('../../../../packages/shared/src/types/api.ts')
const PRD = read('../../../../prd.md')

/**
 * B491（2026-12-29 用户定）：未确认的成绩不算挑战，也不算已攻克。
 * 四个出口必须同一个口径：全部只认 countedAsRecord()/confirmedParticipation。
 */
describe('参与统计口径 · 未确认不算挑战', () => {
  it('challengeStats 只统计已确认的 scored 提交', () => {
    const fn = SUBMISSION.slice(SUBMISSION.indexOf('export async function challengeStats'), SUBMISSION.indexOf('export async function attemptNoOf'))
    expect(fn).toContain("eq(submissions.status, 'scored')")
    expect(fn).toContain('countedAsRecord()')
    expect(SUBMISSION).toContain("import { countedAsRecord } from './record-rule'")
  })

  it('公开用户目录的聚合只统计已确认提交（conqueredCount 与 challengedRounds 同口径）', () => {
    const query = USER_LIST.slice(USER_LIST.indexOf('const stats ='), USER_LIST.indexOf('const cookieTotals ='))
    expect(query).toContain("eq(submissions.status, 'scored')")
    expect(query).toContain('countedAsRecord()')
    expect(query).toContain('countDistinct(submissions.articleId)')
    expect(USER_LIST).toContain("import { countedAsRecord } from './record-rule'")
    expect(USERS_ROUTE).toContain('已确认的参与场次')
  })

  it('participations.attempts 只重算已确认提交；待确认指针置回时 attempts 不增加', () => {
    const compute = PARTICIPATIONS.slice(PARTICIPATIONS.indexOf('async function computeParticipation('), PARTICIPATIONS.indexOf('/** 幂等写一行 */'))
    expect(compute).toContain('attempts: count()')
    expect(compute).toContain('Number(agg.attempts ?? 0) === 0')
    expect(compute).toContain('attempts: Number(agg.attempts)')
    expect(compute).toContain('where(allScoredOf(userId, articleId))')
    const pending = PARTICIPATIONS.slice(PARTICIPATIONS.indexOf('export async function ensurePendingParticipation'), PARTICIPATIONS.indexOf('/** 确认时的**统计聚合**'))
    expect(pending).toContain("submissions.status} = 'scored' and ${countedAsRecord()}")
    expect(pending).toContain('未确认不增加参与次数')
  })

  it('个人主页 conqueredCount 只认 confirmedParticipation；PRD 已写未确认不算挑战', () => {
    expect(CONQUEST).toContain('confirmedParticipation')
    expect(CONQUEST).not.toContain("eq(submissions.status, 'scored')")
    expect(PRD).toContain('未确认的出分不计入挑战/参与次数')
    expect(PRD).toContain('我已确认的评测次数（含重录；未确认不算）')
    expect(SHARED).toContain('已确认的出分提交次数')
    expect(SHARED).not.toContain('出过分的提交次数')
  })
})
