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
 * 语音提测和生词复习都用 `cookieFlowStep` → scene='cookie'，现在由 flashies-three 播放。
 * 生词复习页不许自己再写一个饼干绘制 / 旧 canvas。
 */
describe('生词复习的饼干奖励（flashies-three 命令式）', () => {
  it('复用共享的 cookieFlowStep 视图，接入 flashies-three，不自己画饼干', () => {
    expect(TS).toContain('cookieFlowStep')
    expect(TS).toContain("selectComponent('#flashies-flow')")
    expect(TS).toContain('flow.show(view)')
    expect(TS).toContain('flow.hide()')
    expect(TS).toContain('onFlashiesClicked')
    /** 分包异步化：等占位替换成真组件再 show；等待期间被中断就放弃 */
    expect(TS).toContain('waitForFlashies(this, { alive: () => this.flashiesOpen })')
    expect(TS).not.toContain('flashiesSteps')
    expect(TS).not.toContain('drawCookie')
    expect(WXML).toContain('<flashies-three')
    expect(WXML).toContain('id="flashies-flow"')
    expect(WXML).toContain('bind:clicked="onFlashiesClicked"')
    expect(WXML).toContain('bind:failed="onFlashiesFailed"')
    expect(WXML).toContain('bind:done="onFlashiesDone"')
    expect(WXML).toContain('bind:interrupt="onFlashiesInterrupt"')
    /** 新 API 不传 show/steps；组件常驻，自己按 open 显隐并卸载 canvas */
    expect(WXML).not.toMatch(/<flashies-three[^>]*\bsteps=/)
    expect(WXML).not.toMatch(/<flashies-three[^>]*\bshow=/)
    expect(WXML).not.toMatch(/<flashies-three[^>]*wx:if=/)
    expect(JSON_SRC).toContain('"flashies-three"')
    expect(JSON_SRC).toContain('"/subpackages/flashies/components/flashies-three/index"')
    expect(JSON_SRC).toContain('"componentPlaceholder"')
    expect(JSON_SRC).toMatch(/"flashies-three"\s*:\s*"view"/)
    expect(JSON_SRC).not.toMatch(/"flashies"\s*:/)
    expect(STEPS).toContain('export function cookieFlowStep')
    expect(STEPS).toContain("scene: 'cookie'")
  })

  it('单屏 show → clicked → hide → done；earned=0 不弹；中断 / 失败也收口回生词本', () => {
    expect(TS).toContain('if (res.earned > 0) {')
    expect(TS).toContain('this.showEarnedFlashies(res.earned)')
    expect(TS).toContain("cursor: '第 1 步'")
    expect(TS).toContain("title: step.title")
    expect(TS).toContain("actions: [{ key: step.key || 'cookie', label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }]")
    expect(TS).toContain("if (key && key !== 'cookie') return")
    expect(TS).toContain('onHide()')
    expect(TS).toContain('if (this.flashiesOpen) this.onFlashiesInterrupt()')
    expect(TS).toContain('finishFlashiesLeave()')
    expect(TS).toContain('onFlashiesFailed')
    /** render（转场启动异常）只记日志；其余失败 → 回生词本（leaveAfterSettle 的 toast 用户可见） */
    expect(TS).toContain("if (d.stage === 'render') return")
  })
})
