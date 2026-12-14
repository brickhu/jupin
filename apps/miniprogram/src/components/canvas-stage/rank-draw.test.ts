import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  RANK_BG,
  RANK_CARS,
  RANK_DURATION_MS,
  RANK_FG,
  RANK_SETTLED_MS,
  RANK_TIMING,
  rankFramesAt,
} from './rank-draw'
import { canvasSceneOf } from './scenes'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const SRC = readFileSync(DIR + 'rank-draw.ts', 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\/\/[^\n]*/g, ' ')
const SCENES = readFileSync(DIR + 'scenes.ts', 'utf-8')

/**
 * ⭐ 排名动画的守门。
 *
 * 这些都是「画面不对但不会报错」的事：
 *   · 三车没真正冲出去 / 没有从右边回来 / 并行阶段跑出画布
 *   · 过渡帧中的车突然瞬移（返程、落定、按钮时刻）
 *   · 静态预览停在动画中段（SETTLED_T=1.4s，而这时排名还没成形）
 */
describe('rank 场景注册与视觉主题', () => {
  it('⭐ 一段代码：绘制 + 2.6s 时长 + 2.3s 静态落定帧 + 无音效', () => {
    const scene = canvasSceneOf('rank')
    expect(scene?.durationMs).toBe(RANK_DURATION_MS)
    expect(scene?.settledMs).toBe(RANK_SETTLED_MS)
    expect(scene?.sounds).toEqual([])
    expect(typeof scene?.draw).toBe('function')
    expect(SCENES).toContain('rank: RANK')
  })

  it('红 / 黄 / 蓝三车分三线，车身都是高饱和平色', () => {
    expect(RANK_CARS.map((c) => c.id)).toEqual(['red', 'yellow', 'blue'])
    expect(RANK_CARS.map((c) => c.laneY)).toEqual([33, 50, 67])
    expect(RANK_CARS.map((c) => c.main)).toEqual(['#FF5548', '#FFD23F', '#469BFF'])
    expect(RANK_CARS.map((c) => c.baseX)).toEqual([45, 50, 55])
  })

  it('夜赛深蓝 + 暖白；绘制不使用渐变（保持平涂）', () => {
    expect(RANK_BG).toBe('#0D1B2A')
    expect(RANK_FG).toBe('#F7F4EA')
    expect(SRC).not.toContain('createLinearGradient')
    expect(SRC).not.toContain('createRadialGradient')
    /** 纯绘制：不碰 wx / Component，浏览器逐帧验收也走同一份函数 */
    expect(SRC).not.toContain('wx.')
    expect(SRC).not.toContain('Component(')
    expect(SRC).toContain('export function drawRank')
  })
})

describe('rank 动画叙事：冲出 → 消失 → 返中 → 交错并行', () => {
  it('⭐ 0.2–0.3s：三车都已从左缘进来，错峰车头朝右', () => {
    const at = (t: number) => rankFramesAt(t)
    const early = at(0.2)
    expect(early.every((f) => f.visible)).toBe(true)
    expect(early.every((f) => f.phase === 'dash' && f.dir === 1)).toBe(true)
    /** 同一时刻三车前后错开：蓝（最早出发）> 黄 > 红 */
    expect(early[2]!.x).toBeGreaterThan(early[1]!.x)
    expect(early[1]!.x).toBeGreaterThan(early[0]!.x)
    for (const f of at(0.3)) {
      expect(f.visible).toBe(true)
      expect(f.phase).toBe('dash')
      expect(f.speed).toBe(1)
    }
  })

  it('⭐ 0.57s 后全部从右侧消失，留一段只有赛道的呼吸', () => {
    for (const t of [0.58, 0.65]) {
      const fs = rankFramesAt(t)
      expect(fs.every((f) => !f.visible)).toBe(true)
      expect(fs.every((f) => f.phase === 'gap')).toBe(true)
    }
  })

  it('⭐ 0.8s 起从右侧返回，车头朝左，向中心收拢', () => {
    const at = (t: number) => rankFramesAt(t)
    for (const f of at(0.8)) {
      expect(f.visible).toBe(true)
      expect(f.phase).toBe('return')
      expect(f.dir).toBe(-1)
      expect(f.x).toBeGreaterThan(80)
    }
    /** 时间往后走，三车 x 都变小（向左回到中心） */
    for (let i = 0; i < 3; i++) {
      expect(at(1.1)[i]!.x).toBeLessThan(at(0.8)[i]!.x)
    }
    /** 1.3s 三车刚好落在中心的三个基准位（平均 50） */
    for (const [i, f] of at(1.3).entries()) {
      expect(f.x).toBeCloseTo(RANK_CARS[i]!.baseX, 5)
      expect(f.y).toBeCloseTo(RANK_CARS[i]!.laneY, 5)
      expect(f.phase).toBe('weave')
    }
  })

  it('⭐ 并行阶段一前一后交错：2.3s 红在左、蓝在右；2.8s 反过来，并一直在中心区', () => {
    const at = (t: number) => rankFramesAt(t)
    const a = at(2.3)
    expect(a.map((f) => Math.round(f.x))).toEqual([38, 50, 62])
    /** 过了半个周期，前后顺序倒过来（交错，而不是三辆一起左右平移） */
    const b = at(2.8)
    expect(b[0]!.x).toBeGreaterThan(b[1]!.x)
    expect(b[1]!.x).toBeGreaterThan(b[2]!.x)
    expect(b[2]!.x).toBeLessThan(a[2]!.x - 10)
    /** 永远不冲出画布：车身最远点（24.5）仍在 0–100 内 */
    for (let t = RANK_TIMING.weaveStart; t <= 4.4; t += 0.04) {
      for (const f of at(t)) {
        expect(f.x - 24.5).toBeGreaterThanOrEqual(0)
        expect(f.x + 24.5).toBeLessThanOrEqual(100)
        expect(f.visible).toBe(true)
        expect(f.dir).toBe(-1)
      }
    }
  })

  it('⭐ 按钮出现（2.6s）后运动没有停：前后两帧还在变', () => {
    const before = rankFramesAt(2.6)
    const after = rankFramesAt(2.7)
    expect(before.some((f, i) => Math.abs(f.x - after[i]!.x) > 0.5)).toBe(true)
    /** 确认按钮要等完整动画；静态帧晚于成形时刻、早于按钮出现 */
    expect(RANK_DURATION_MS).toBe(2600)
    expect(RANK_SETTLED_MS).toBeGreaterThan(RANK_TIMING.weaveStart * 1000)
    expect(RANK_SETTLED_MS).toBeLessThan(RANK_DURATION_MS)
  })

  it('并行段的速度 / 水花强度大于 0，停车冲刺前没有误画水花', () => {
    for (const f of rankFramesAt(2.3)) {
      expect(f.weave).toBeGreaterThan(0.99)
      expect(f.speed).toBeGreaterThan(0.25)
    }
    for (const f of rankFramesAt(0.65)) expect(f.speed).toBe(0)
  })
})
