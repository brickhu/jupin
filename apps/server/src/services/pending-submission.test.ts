import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { pendingRefOf } from './participations'

/**
 * ⭐⭐ 「待确认战绩」看**参与行自己的状态**（`status='pending'` + `pending_submission_id`），
 * 不是再去 submissions 里挑「最近一条未确认」。
 *
 * 每次提交出分：状态切回 pending、指针指向这一条；用户点「更新最佳」或「保留最佳」
 * 确认后：状态转 confirmed、指针清空。确认掉指针那条之后，历史上别的未确认提交
 * 不该再被翻出来变成无端冒出的「待确认战绩」胶囊。
 */
describe('待确认战绩 · 参与行状态', () => {
  it('⭐ pending + 有指针 ⇒ 待确认就是指针指向的 submission', () => {
    expect(pendingRefOf({ status: 'pending', pendingRef: 'aaaaaaaaaaaaaaaa' })).toBe('aaaaaaaaaaaaaaaa')
  })

  it('⭐ confirmed ⇒ 没有待确认（即使旧指针还在也不读）', () => {
    expect(pendingRefOf({ status: 'confirmed', pendingRef: 'aaaaaaaaaaaaaaaa' })).toBeNull()
  })

  it('pending 但没有指针 ⇒ 没有待确认', () => {
    expect(pendingRefOf({ status: 'pending', pendingRef: null })).toBeNull()
    expect(pendingRefOf({ status: 'pending', pendingRef: undefined })).toBeNull()
    expect(pendingRefOf({})).toBeNull()
  })

  it('⭐⭐ 提交要把参与行切回 pending（已有行也一样）；读接口用参与行指针，不再按时间挑未确认', () => {
    const src = readFileSync(fileURLToPath(new URL('./participations.ts', import.meta.url)), 'utf-8')
    expect(src).toContain("onDuplicateKeyUpdate({ set: { pendingSubmissionId: submissionId, status: 'pending' } })")
    expect(src).toContain('pendingSubmissionOf(row.userId, row.articleId, row.pendingRef, row.status)')
    /** 旧读法：直接查所有 scored 未确认、按 createdAt 倒序取最近 —— 已删 */
    expect(src).not.toContain('orderBy(desc(submissions.createdAt))')
    /** 两处读取都要把参与行的状态 / 指针选出来 */
    expect(src.match(/pendingRef: participations\.pendingSubmissionId/g)?.length).toBe(2)
    expect(src.match(/status: participations\.status/g)?.length).toBe(2)
  })
})
