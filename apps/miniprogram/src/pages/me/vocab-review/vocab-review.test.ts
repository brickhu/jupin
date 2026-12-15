import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'vocab-review.ts')
const WXML = read(DIR + 'vocab-review.wxml')
const JSON_SRC = read(DIR + 'vocab-review.json')
const STEPS = read(DIR + '../../../components/flashies/flashies-steps.ts')

/**
 * 语音提测和生词复习都用 `cookieFlowStep` → scene='cookie'，现在由 flashies 的 XR 场景播放。
 * 生词复习页不许自己再写一个饼干绘制 / 旧 canvas。
 */
describe('生词复习的饼干奖励', () => {
  it('复用共享的 cookieFlowStep，接入 flashies，不自己画饼干', () => {
    expect(TS).toContain('cookieFlowStep')
    expect(TS).toContain('flashiesShow')
    expect(TS).toContain('flashiesSteps')
    expect(TS).not.toContain('drawCookie')
    expect(WXML).toContain('<flashies')
    expect(WXML).toContain('bind:done="onFlashiesDone"')
    expect(JSON_SRC).toContain('"flashies"')
    expect(STEPS).toContain('export function cookieFlowStep')
    expect(STEPS).toContain("scene: 'cookie'")
  })
})
