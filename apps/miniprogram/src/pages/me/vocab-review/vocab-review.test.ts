import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'vocab-review.ts')
const WXML = read(DIR + 'vocab-review.wxml')
const JSON_SRC = read(DIR + 'vocab-review.json')
const STEPS = read(DIR + '../../../lib/flashies-steps.ts')

/**
 * 生词复习只发积分、不发饼干（prd §7.6a / §7.12）；积分 > 0 时走积分 Flash
 * （flashies-three 的 `points` 场景：自转的 3D 积分星，用户 2026-12-24 定）。
 */
describe('生词复习的积分奖励（积分 Flash：points 场景）', () => {
  it('没有到期 / 小考模式：直接取复习会话，空态只留返回', () => {
    expect(TS).toContain('fetchVocabReview()')
    expect(TS).toContain('session.sessionId = res.sessionId')
    expect(TS).not.toContain("newRequestId('vocab-session')")
    expect(TS).not.toContain('mode')
    expect(TS).not.toContain('onExtra')
    expect(WXML).not.toContain('reviewTenWords')
    expect(WXML).not.toContain('onExtra')
    expect(TS).toContain("submitVocabReview(\n        card.word,\n        chosen,\n        elapsedMs,")
  })

  it('复用共享的 pointsFlowStep 视图，接入 flashies-three，不自己画星星', () => {
    expect(TS).toContain('pointsFlowStep(points, total)')
    expect(TS).toContain('showPointsFlashies(points: number, total: number)')
    expect(TS).toContain("selectComponent('#flashies-flow')")
    expect(TS).toContain('flow.show(view)')
    expect(TS).toContain('flow.hide()')
    expect(TS).toContain('onFlashiesClicked')
    expect(TS).toContain('waitForFlashies(this, { alive: () => this.flashiesOpen })')
    expect(TS).not.toContain('drawPoints')
    expect(WXML).toContain('<flashies-three')
    expect(WXML).toContain('id="flashies-flow"')
    expect(WXML).toContain('bind:clicked="onFlashiesClicked"')
    expect(WXML).toContain('bind:failed="onFlashiesFailed"')
    expect(WXML).toContain('bind:done="onFlashiesDone"')
    expect(WXML).toContain('bind:interrupt="onFlashiesInterrupt"')
    expect(JSON_SRC).toContain('"flashies-three"')
    expect(JSON_SRC).toContain('"/subpackages/flashies/components/flashies-three/index"')
    expect(JSON_SRC).toContain('"componentPlaceholder"')
    expect(JSON_SRC).toMatch(/"flashies-three"\s*:\s*"view"/)
    expect(STEPS).toContain('export function pointsFlowStep')
    expect(STEPS).toContain("scene: 'points'")
  })

  it('单屏 show → clicked → hide → done；pointsEarned=0 不弹；中断 / 失败也收口回生词本', () => {
    expect(TS).toContain('if (res.pointsEarned > 0) {')
    expect(TS).toContain('this.showPointsFlashies(res.pointsEarned, res.pointsTotal)')
    expect(TS).toContain('me.applyPointsTotal(res.pointsTotal)')
    expect(TS.indexOf('me.applyPointsTotal(res.pointsTotal)')).toBeLessThan(TS.indexOf('this.showPointsFlashies(res.pointsEarned, res.pointsTotal)'))
    expect(TS).toContain('cursor: COPY.messages.common.step1')
    expect(TS).toContain("title: step.title")
    expect(TS).toContain("actions: [{ key: step.key || 'points', label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }]")
    expect(TS).toContain("if (key && key !== 'points') return")
    expect(TS).toContain('onHide()')
    expect(TS).toContain('if (this.flashiesOpen) this.onFlashiesInterrupt()')
    expect(TS).toContain('finishFlashiesLeave()')
    expect(TS).toContain('onFlashiesFailed')
    expect(TS).toContain("if (d.stage === 'render') return")
  })

  it('结果页滚到底部时：弹积分 flash 前先滚回顶部（原生 canvas 否则只覆盖半屏）', () => {
    expect(TS).toContain('scrollTopForFlashies(): Promise<void>')
    expect(TS).toContain('wx.pageScrollTo({ scrollTop: 0, duration: 0, success: finish, fail: finish })')
    const settle = TS.slice(TS.indexOf('async settleAndFinish()'), TS.indexOf('showPointsFlashies(points: number'))
    expect(settle).toContain('if (res.pointsEarned > 0) {')
    expect(settle).toContain('await this.scrollTopForFlashies()')
    expect(settle.indexOf('await this.scrollTopForFlashies()')).toBeLessThan(
      settle.indexOf('this.showPointsFlashies(res.pointsEarned, res.pointsTotal)'),
    )
  })

  it('结算失败留在汇总页给重试，不提前离开；不再出现饼干口径', () => {
    expect(TS).toContain('settleError: (err as Error).message || COPY.messages.pages.meVocabReview.settleAndFinish')
    expect(WXML).toContain('copy.retrySettle')
    expect(TS).not.toContain('cookieFlowStep')
    expect(TS).not.toContain('饼干已到账')
    expect(TS).not.toContain('showEarnedFlashies')
  })
})
