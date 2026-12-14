import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'vocab-review.ts')
const STEPS = read(DIR + '../../../components/flow-modal/flow-modal-steps.ts')
const SCENES = read(DIR + '../../../components/canvas-stage/scenes.ts')
const COOKIE = read(DIR + '../../../components/canvas-stage/cookie-draw.ts')

/**
 * ⭐ 同一种奖励必须走同一条 flow step：
 *   语音提测和生词复习都用 `cookieFlowStep` → scene='cookie' → flow-modal 的 WebGL 饼干。
 *   生词复习页**不许**自己再写一个饼干 canvas / drawCookie。
 */
describe('生词复习的饼干奖励', () => {
  it('复用共享的 cookieFlowStep，不自己画饼干', () => {
    expect(TS).toContain('cookieFlowStep')
    expect(TS).not.toContain('drawCookie')
    expect(STEPS).toContain('export function cookieFlowStep')
    expect(STEPS).toContain("scene: 'cookie'")
  })

  it('scene 注册表里 cookie 只有一个 drawCookie', () => {
    expect(SCENES).toContain('draw: drawCookie')
    expect(SCENES).toContain('cookie: COOKIE')
    expect(COOKIE).toContain('export function drawCookie')
    /** 绘制原点在画布中心，不写死 320rpx */
    expect(COOKIE).toContain('const cx = w / 2')
    expect(COOKIE).toContain('const cy = h / 2')
  })
})
