import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { pendingOfBestSubmission } from './participations'

/**
 * ⭐⭐ 「待确认战绩」的判据：**只看当前最佳战绩那条提交**（`participations.bestSubmissionId`）。
 *
 * 出分即算数之后，低分重读（没破前高）的 `cookies_earned` 是 0，也不会改变战绩；
 * 它们未确认不该一直变出「待确认战绩」胶囊。旧口径（所有未确认里取最近）会让
 * 每次低于前高的重读都变成一颗无端提醒，确认掉一条旧的还会再顶出下一条。
 */
const best = { id: 's1', status: 'scored', score: '92.72471', confirmedAt: null }

describe('待确认战绩 · 只认当前最佳', () => {
  it('⭐ 当前最佳已出分且未确认 ⇒ 待确认（分数转数字）', () => {
    expect(pendingOfBestSubmission(best)).toEqual({ id: 's1', score: 92.72471 })
  })

  it('⭐ 当前最佳已确认 ⇒ 没有待确认', () => {
    expect(pendingOfBestSubmission({ ...best, confirmedAt: new Date('2026-12-17T17:37:10Z') })).toBeNull()
  })

  it('还没出分 / 失败 / 没有最佳战绩 ⇒ 都没有待确认', () => {
    expect(pendingOfBestSubmission({ ...best, status: 'scoring' })).toBeNull()
    expect(pendingOfBestSubmission({ ...best, status: 'failed' })).toBeNull()
    expect(pendingOfBestSubmission(null)).toBeNull()
    expect(pendingOfBestSubmission(undefined)).toBeNull()
  })

  it('⭐⭐ 读取口径必须用 withPending(row.bestSubmissionId)，不再是「任何未确认里最近的一条」', () => {
    const src = readFileSync(fileURLToPath(new URL('./participations.ts', import.meta.url)), 'utf-8')
    expect(src).toContain('pendingSubmissionOf(row.userId, row.articleId, row.bestSubmissionId)')
    expect(src).toContain('eq(submissions.id, bestSubmissionId)')
    expect(src).not.toContain('orderBy(desc(submissions.createdAt))')
  })
})
