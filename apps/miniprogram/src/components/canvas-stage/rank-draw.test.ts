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
  rankCornerPoseAt,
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

  it('红 / 黄 / 蓝三车：侧面镜头近大远小，弯道镜头远 / 中 / 近三车道', () => {
    expect(RANK_CARS.map((c) => c.id)).toEqual(['red', 'yellow', 'blue'])
    expect(RANK_CARS.map((c) => c.main)).toEqual(['#FF5548', '#FFD23F', '#469BFF'])
    expect(RANK_CARS.map((c) => c.baseX)).toEqual([45, 50, 55])
    /** 侧面停格：红在上/远/小，蓝在下/近/大（透视不是三条一样大的横轨） */
    expect(RANK_CARS.map((c) => c.laneY)).toEqual([37, 51, 65])
    expect(RANK_CARS.map((c) => c.sideScale)).toEqual([0.86, 1, 1.14])
    expect(RANK_CARS.map((c) => c.cornerLane)).toEqual([1, 0, -1])
  })

  it('夜赛深蓝 #06111C + 暖白；夜空 / 湿路面用渐变，但不再有旧的满屏杂物', () => {
    expect(RANK_BG).toBe('#06111C')
    expect(RANK_FG).toBe('#F7F4EA')
    /** 场景自己画完整夜景：天空、路面用渐变；车本身仍是平涂，不靠渐变做体积 */
    expect(SRC).toContain('createLinearGradient')
    expect(SRC).toContain('createRadialGradient')
    /** 旧的同心圆 / 棋盘格 / 满屏速度线已经删掉，背景只留赛道现场的大色块 */
    expect(SRC).not.toContain('drawSpeedField')
    expect(SRC).not.toContain('drawCircuit')
    expect(SRC).not.toContain('col < 34')
    expect(SRC).not.toContain('arc(50, 48, 42')
    /** 纯绘制：不碰 wx / Component，浏览器逐帧验收也走同一份函数 */
    expect(SRC).not.toContain('wx.')
    expect(SRC).not.toContain('Component(')
    expect(SRC).toContain('export function drawRank')
  })
})

describe('rank 动画叙事：弯道透视冲出 → 消失 → 甩镜 → 侧面竞速', () => {
  it('⭐ 弯道是真正的倒数透视：远小近大，路和车沿同一方向转弯', () => {
    const far = rankCornerPoseAt(0, 0)
    const mid = rankCornerPoseAt(0.5, 0)
    const near = rankCornerPoseAt(1, 0)
    expect(far.scale).toBeCloseTo(0.48, 5)
    expect(mid.scale).toBeGreaterThan(far.scale + 0.15)
    expect(near.scale).toBeCloseTo(1.5, 5)
    expect(near.x).toBeGreaterThan(mid.x + 50)
    expect(near.y).toBeGreaterThan(mid.y + 20)
    /** 入弯时车头略朝上，出弯时车头向右下压（角度随弯道变化，不是整块平移） */
    expect(far.angle).toBeLessThan(0)
    expect(near.angle).toBeGreaterThan(0.25)
    /** 同一 s：红在上 / 黄居中 / 蓝在下（弯道三车道） */
    const top = rankCornerPoseAt(0.5, 1)
    const bottom = rankCornerPoseAt(0.5, -1)
    expect(top.y).toBeLessThan(mid.y)
    expect(bottom.y).toBeGreaterThan(mid.y)
  })

  it('⭐ 0.2–0.3s：三车都从弯道左侧进来，蓝（最早出发）最靠前、最大，车头朝右', () => {
    const at = (t: number) => rankFramesAt(t)
    const early = at(0.2)
    expect(early.every((f) => f.visible)).toBe(true)
    expect(early.every((f) => f.phase === 'dash' && f.dir === 1)).toBe(true)
    /** 错峰：蓝已冲得更远，三车沿弯道斜向排开 */
    expect(early[2]!.x).toBeGreaterThan(early[1]!.x)
    expect(early[1]!.x).toBeGreaterThan(early[0]!.x)
    expect(early[2]!.scale).toBeGreaterThan(early[0]!.scale)
    expect(early[2]!.y).toBeGreaterThan(early[0]!.y)
    for (const f of at(0.3)) {
      expect(f.visible).toBe(true)
      expect(f.phase).toBe('dash')
      expect(f.speed).toBe(1)
      /** 车头沿弯道切线：0.3s 已经向右下偏 */
      expect(f.tilt).toBeGreaterThan(0.1)
    }
    /** 0.4s：蓝车已被透视放大到 >1.2 倍，红车缩小；彼此距离更拉开 */
    const later = at(0.4)
    expect(later[2]!.scale).toBeGreaterThan(1.15)
    expect(later[1]!.scale).toBeLessThan(later[2]!.scale)
    expect(later[0]!.x).toBeLessThan(later[1]!.x)
  })

  it('⭐ 0.57s 后全部从右侧消失，0.57–0.70s 是两镜之间的空镜 / 甩镜', () => {
    for (const t of [0.58, 0.65]) {
      const fs = rankFramesAt(t)
      expect(fs.every((f) => !f.visible)).toBe(true)
      expect(fs.every((f) => f.phase === 'gap')).toBe(true)
    }
    /** 甩镜本身在绘制里（两幅背景错位滑入 + clip），空镜帧上看不到车 */
    expect(SRC).toContain('whipProgress')
    expect(SRC).toContain('drawWhipSeam')
    expect(SRC).toContain('drawCornerBackdrop')
    expect(SRC).toContain('drawStraightBackdrop')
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
    /** 1.3s 三车刚好落在中心的三个基准位（平均 50），并切到近大远小的侧面车道 */
    for (const [i, f] of at(1.3).entries()) {
      expect(f.x).toBeCloseTo(RANK_CARS[i]!.baseX, 5)
      expect(f.y).toBeCloseTo(RANK_CARS[i]!.laneY, 5)
      expect(f.scale).toBeCloseTo(RANK_CARS[i]!.sideScale, 5)
      expect(f.phase).toBe('weave')
    }
    /** 停格是侧面竞速：不是三条同宽的横轨，红 / 黄 / 蓝依次变大、靠下 */
    expect(at(2.3)[0]!.scale).toBeLessThan(at(2.3)[1]!.scale)
    expect(at(2.3)[1]!.scale).toBeLessThan(at(2.3)[2]!.scale)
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
    /** 永远不冲出画布：每个车道按自己的车宽（24.5 × 大小）留在 0–100 内 */
    for (let t = RANK_TIMING.weaveStart; t <= 4.4; t += 0.04) {
      for (const f of at(t)) {
        expect(f.x - 24.5 * f.scale).toBeGreaterThanOrEqual(0)
        expect(f.x + 24.5 * f.scale).toBeLessThanOrEqual(100)
        expect(f.visible).toBe(true)
        expect(f.dir).toBe(-1)
        expect(f.scale).toBeGreaterThan(0.85)
        expect(f.scale).toBeLessThan(1.15)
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
