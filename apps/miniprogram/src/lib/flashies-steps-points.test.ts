import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { TERMS } from '../copy/zh-CN'
import { POINTS_BG, POINTS_FG, cookieFlowStep, pointsFlowStep } from './flashies-steps'
import { normalizeView } from '../subpackages/flashies/components/flashies-three/view'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const MODELS = read('../subpackages/flashies/components/flashies-three/models.ts')
const STAGE = read('../subpackages/flashies/components/flashies-three/shared-stage.ts')
const SOUNDS = read('../subpackages/flashies/components/flashies-three/sounds.ts')

/**
 * 积分到账 Flash（用户 2026-12-24 定：每次增加积分都弹）：
 *   · pointsFlowStep 是唯一的文案 / 配色 / 场景来源；
 *   · scene='points' 对应自转的 3D 亮黄五角星模型。
 */
describe('积分 Flash · pointsFlowStep', () => {
  it('标题「积分+N」/ 深蓝底暖黄字 / scene=points / key=points；只有这一份', () => {
    const step = pointsFlowStep(42, 142)
    expect(step).toEqual({
      key: 'points',
      title: TERMS.points + '+42',
      content: '您的总' + TERMS.points + '已更新为142',
      theme: { bg: POINTS_BG, fg: POINTS_FG },
      scene: 'points',
    })
    expect(POINTS_BG).toBe('#2B3A8F')
    expect(POINTS_FG).toBe('#FFF4C2')
  })

  it('⭐ 描述文案用服务端总额：向下取整；缺总额 / 非法总额才回退旧文案', () => {
    expect(pointsFlowStep(42, 142.9).content).toBe('您的总' + TERMS.points + '已更新为142')
    expect(pointsFlowStep(42, 0).content).toBe('您的总' + TERMS.points + '已更新为0')
    expect(pointsFlowStep(42, -5).content).toBe('您的总' + TERMS.points + '已更新为0')
    expect(pointsFlowStep(42).content).toBe('每次确认成绩都会累积，只增不减')
    expect(pointsFlowStep(42, Number.NaN).content).toBe('每次确认成绩都会累积，只增不减')
  })

  it('向下取整 / 0 与脏值不出现负数；与饼干一步互不串场景', () => {
    expect(pointsFlowStep(7.9).title).toBe(TERMS.points + '+7')
    expect(pointsFlowStep(0).title).toBe(TERMS.points + '+0')
    expect(pointsFlowStep(-5).title).toBe(TERMS.points + '+0')
    expect(pointsFlowStep(Number.NaN).title).toBe(TERMS.points + '+0')
    expect(cookieFlowStep(3).scene).toBe('cookie')
    expect(pointsFlowStep(3).scene).toBe('points')
  })

  it('points scene 能通过 normalizeView 校验（不是未知 scene）', () => {
    const r = normalizeView({ cursor: '第 1 步', scene: 'points', title: TERMS.points + '+42' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.view.scene).toBe('points')
  })
})

describe('积分 Flash · 场景接入', () => {
  it('模型分派：points → createPoints3DModel；共享舞台接受 points 场景', () => {
    expect(MODELS).toContain("if (kind === 'points') return createPoints3DModel()")
    expect(MODELS).toContain("import { createPoints3DModel } from './points3d-model'")
    expect(STAGE).toContain("s === 'points'")
  })

  it('points 没有专属入场音：空表，不能回落成 cookie 的落地闷响', () => {
    expect(SOUNDS).toContain('points: []')
  })
})
