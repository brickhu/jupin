import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')

const POINTS = read('./points.ts')
const SETTLE = read('./settle.ts')
const CONFIRM = read('./confirm.ts')
const ME_VIEW = read('./me-view.ts')
const PUBLIC = read('../routes/public.ts')
const SUBMISSION_ROUTE = read('../routes/submissions.ts')

/** 积分：只增不减的参与累积（prd §7.6a，用户 2026-12-23 定） */
describe('积分 · 记账与结算（规则见 shared/points.ts 的纯函数与单测）', () => {
  it('⭐ settle 按 得分 × 难度系数 算积分并落快照，同一事务里入账；幂等键是提交 id', () => {
    expect(SETTLE).toContain('readingPointsOf({ score, difficulty: traits.difficulty })')
    expect(SETTLE).toContain('pointsEarned: points.earned')
    expect(SETTLE).toContain('pointsMeta: JSON.stringify(')
    const grantAt = SETTLE.indexOf('await grantPoints(tx, {')
    expect(grantAt).toBeGreaterThan(-1)
    expect(SETTLE).toContain('reason: POINT_REASON.reading')
    expect(SETTLE).toContain("refType: 'submission'")
    expect(SETTLE).toContain('refId: submissionId')
    /** 入账必须在带 cookies_earned IS NULL 守卫的结算事务里（只跑一次） */
    expect(SETTLE.indexOf('isNull(submissions.cookiesEarned)')).toBeLessThan(grantAt)
  })

  it('⭐ 积分账本：只入不出 —— 没有出账/扣减函数，且负的 delta 不写账', () => {
    expect(POINTS).not.toMatch(/spendPoints|deductPoints|reducePoints/)
    expect(POINTS).not.toContain('delta: -')
    expect(POINTS).toContain('if (delta <= 0) return { granted: false, delta: 0 }')
    expect(POINTS).toContain('onDuplicateKeyUpdate')
  })

  it('⭐ 确认响应 / me / 公开主页都给出积分读出口', () => {
    expect(CONFIRM).toContain('points: { earned: 0, total: await readPoints(userId) }')
    expect(CONFIRM).toContain('total: await readPoints(userId)')
    expect(ME_VIEW).toContain('readPoints(userId)')
    expect(PUBLIC).toContain('readPoints(u.id)')
    expect(SUBMISSION_ROUTE).toContain('points: r.points')
  })
})
