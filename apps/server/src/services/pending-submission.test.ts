import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { pendingRefOf } from './participations'

/**
 * ⭐⭐ 「待确认战绩」只看 participation 上的 `pending_submission_id` 指针：
 * 有值 = 这一句有待确认的成绩单，为空 = 没有。
 *
 * 提交出分时把这一条的 ID 写进指针；用户点「更新最佳」或「保留最佳」确认后清空。
 * 不再从 submissions 里按时间挑「最近未确认」—— 那样确认掉指针那条后，
 * 历史上别的未确认提交会被重新翻出来，变成无端冒出的「待确认战绩」胶囊。
 */
describe('待确认战绩 · participation.pending_submission_id', () => {
  it('⭐ 指针有值 ⇒ 待确认就是它；空 / undefined ⇒ 没有待确认', () => {
    expect(pendingRefOf('aaaaaaaaaaaaaaaa')).toBe('aaaaaaaaaaaaaaaa')
    expect(pendingRefOf(null)).toBeNull()
    expect(pendingRefOf(undefined)).toBeNull()
    expect(pendingRefOf('')).toBeNull()
  })

  it('⭐⭐ 读接口用参与行指针（不按时间挑未确认）；提交切回 pending，确认清空', () => {
    const src = readFileSync(fileURLToPath(new URL('./participations.ts', import.meta.url)), 'utf-8')
    expect(src).toContain('pendingSubmissionOf(row.userId, row.articleId, row.pendingRef)')
    /** 旧读法：直接查所有 scored 未确认、按 createdAt 倒序取最近 —— 已删 */
    expect(src).not.toContain('orderBy(desc(submissions.createdAt))')
    /** 两处读取都要把参与行的 pending 指针选出来 */
    expect(src.match(/pendingRef: participations\.pendingSubmissionId/g)?.length).toBe(2)
    /** 提交时写指针（已有行也一样）；pending 只由指针表达，不再有 status 列 */
    expect(src).toContain('pendingSubmissionId: submissionId')
    expect(src).not.toContain("status: 'pending'")
    /** 提交出分时 attempts 按 scored 提交数现算（+1），不改 best（等确认） */
    expect(src).toContain('attempts: sql`(select count(*) from ${submissions}')
    /** 确认时清空指针（具体数值由变量 patch 写入，避免清掉更新提交的指针） */
    expect(src).toContain('pendingSubmissionId = null')
    expect(src).toContain('patch.pendingSubmissionId = pendingSubmissionId')
  })

  it('⭐ B437：提交事务必须拿到 insert 结果 → ensurePendingParticipation → 再 return result（禁止提前 return）', () => {
    const routes = readFileSync(fileURLToPath(new URL('../routes/submissions.ts', import.meta.url)), 'utf-8')
    const start = routes.indexOf('inserted = await db.transaction(async (tx) => {')
    const end = routes.indexOf('} catch (err)', start)
    const block = routes.slice(start, end)
    expect(start).toBeGreaterThan(-1)
    expect(block).toContain('const result = await tx')
    const iInsert = block.indexOf('const result = await tx')
    const iEnsure = block.indexOf('await ensurePendingParticipation')
    const iReturn = block.indexOf('return result', iEnsure)
    expect(iInsert).toBeGreaterThanOrEqual(0)
    expect(iEnsure).toBeGreaterThan(iInsert)
    expect(iReturn).toBeGreaterThan(iEnsure)
    expect(block).not.toMatch(/\n\s*return tx\b/)
  })

})
