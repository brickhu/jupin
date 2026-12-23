import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'vocab-review.ts')
const WXML = read(DIR + 'vocab-review.wxml')
const JSON_SRC = read(DIR + 'vocab-review.json')

/**
 * 生词复习只发积分、不发饼干（prd §7.6a / §7.12，用户 2026-12-23 定）。
 * 结算走「完成复习」一次性入账；不再接饼干 flashies。
 */
describe('生词复习的积分奖励（不再弹饼干）', () => {
  it('整场结束点「完成复习」才调用结算；返回的积分以服务端为准', () => {
    expect(TS).toContain('settleVocabReview(this.session.sessionId)')
    expect(TS).toContain('this.session.pointsEarned = res.pointsEarned')
    expect(TS).toContain("title: this.session.pointsEarned > 0 ? '积分 +' + this.session.pointsEarned : '复习完成'")
    expect(TS).toContain('onFinishReview')
    expect(TS).toContain('settleAndFinish')
  })

  it('不再有饼干 flashies / cookieFlowStep / 自己画饼干', () => {
    expect(TS).not.toContain('cookieFlowStep')
    /** 不再引用 flashies 分包的任何运行时工具（import 行里不能出现 flashies） */
    expect(TS).not.toMatch(/import[^\n]*flashies/)
    expect(TS).not.toContain('waitForFlashies')
    expect(TS).not.toContain('drawCookie')
    expect(TS).not.toContain('饼干已到账')
    expect(TS).not.toContain('showEarnedFlashies')
    expect(WXML).not.toContain('flashies-three')
    expect(WXML).not.toContain('flashies-flow')
    expect(JSON_SRC).not.toContain('flashies')
    expect(JSON_SRC).not.toContain('componentPlaceholder')
  })

  it('结算失败留在汇总页给重试，不提前离开', () => {
    expect(TS).toContain("settleError: (err as Error).message || '结算失败，点重试'")
    expect(WXML).toContain('重试结算')
  })
})
