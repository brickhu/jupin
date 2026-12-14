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
 * ⭐ 排名动画的守门（第三轮：全片一条弯道、一个透视机位）。
 *
 * 这些都是「画面不对但不会报错」的事：
 *   · 三车没有沿同一条透视弯道冲出去 / 第二镜又滑回平直侧拍
 *   · 返回时不是从右侧冲向左上、而是瞬移或反向
 *   · 并行阶段跑出画布、大小不随透视变化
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

  it('红 / 黄 / 蓝三车：弯道三车道、中央的三个基准位置，车漆是平涂高饱和色', () => {
    expect(RANK_CARS.map((c) => c.id)).toEqual(['red', 'yellow', 'blue'])
    expect(RANK_CARS.map((c) => c.main)).toEqual(['#FF5548', '#FFD23F', '#469BFF'])
    expect(RANK_CARS.map((c) => c.cornerLane)).toEqual([1, 0, -1])
    expect(RANK_CARS.map((c) => c.baseS)).toEqual([0.54, 0.58, 0.62])
  })

  it('画布透明、单色平涂的玩具画风；弯带两缘用多层透明度淡出，无灯 / 路肩 / 护栏 / 渐变高光', () => {
    expect(RANK_BG).toBe('#06111C')
    expect(RANK_FG).toBe('#F7F4EA')
    /** 第五轮：canvas 不再铺整块背景（透明），底色只有 theme 给 */
    expect(SRC).not.toContain('paintNight')
    expect(SRC).not.toContain('drawCornerBackdrop')
    expect(SRC).not.toContain('fillRect(0, 0, 100, 100)')
    expect(SRC).toContain('drawCornerTrack')
    /** 赛道是圆润的平涂弯带；两缘的柔和淡出由多层半透明带叠出，不露硬边 */
    expect(SRC).toContain('roundedRectPath')
    expect(SRC).toContain('TRACK_LAYERS')
    expect(SRC).toContain('TRACK_EDGE_INNER')
    expect(SRC).toContain('globalAlpha = fade * increment')
    /** 不要渐变高光、不要灯 / 路肩 / 护栏 */
    expect(SRC).not.toContain('createLinearGradient')
    expect(SRC).not.toContain('createRadialGradient')
    expect(SRC).not.toContain('rgba(')
    expect(SRC).not.toContain('drawFloodlight')
    expect(SRC).not.toContain('paintHorizonGlow')
    /** 车漆只有一种主色使用；不再有四种配色分层（shade / light / deep / 玻璃专属色） */
    expect(SRC).not.toContain('spec.shade')
    expect(SRC).not.toContain('spec.light')
    expect(SRC).not.toContain('spec.deep')
    expect(SRC).not.toContain('#8E3432')
    /** 第二镜沿用同一透视：没有切到平直侧拍的背景、没有甩镜 / clip 过渡 */
    expect(SRC).not.toContain('drawStraightBackdrop')
    expect(SRC).not.toContain('drawWhipSeam')
    expect(SRC).not.toContain('whipProgress')
    expect(SRC).not.toContain('ctx.clip()')
    /** 背景做了减法：旧版的同心圆 / 棋盘格 / 满屏速度线 / 看台都删了 */
    expect(SRC).not.toContain('drawSpeedField')
    expect(SRC).not.toContain('drawCircuit')
    expect(SRC).not.toContain('drawCornerStand')
    expect(SRC).not.toContain('col < 34')
    expect(SRC).not.toContain('arc(50, 48, 42')
    /** 纯绘制：不碰 wx / Component，浏览器逐帧验收也走同一份函数 */
    expect(SRC).not.toContain('wx.')
    expect(SRC).not.toContain('Component(')
    expect(SRC).toContain('export function drawRank')
  })
})

describe('弯道透视 → 右侧返中 → 同一条弯道上并行（全片一镜到底）', () => {
  it('⭐ 弯道是平滑均匀的透视：远小近大（0.62 → 1.20），路和车沿同一方向转弯', () => {
    const far = rankCornerPoseAt(0, 0)
    const mid = rankCornerPoseAt(0.5, 0)
    const near = rankCornerPoseAt(1, 0)
    expect(far.scale).toBeCloseTo(0.62, 5)
    expect(mid.scale).toBeCloseTo(0.91, 5)
    expect(near.scale).toBeCloseTo(1.2, 5)
    /** 宽度是线性均匀的 0.62→1.20，不再用倒数式突然膨胀 */
    expect(near.scale - mid.scale).toBeCloseTo(mid.scale - far.scale, 5)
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

  it('⭐ 0.2–0.4s：三车从左上沿弯道冲出来，蓝最先、最大，车头朝右', () => {
    const at = (t: number) => rankFramesAt(t)
    const early = at(0.2)
    expect(early.every((f) => f.visible)).toBe(true)
    expect(early.every((f) => f.phase === 'dash' && f.dir === 1)).toBe(true)
    expect(early[2]!.x).toBeGreaterThan(early[1]!.x)
    expect(early[1]!.x).toBeGreaterThan(early[0]!.x)
    expect(early[2]!.scale).toBeGreaterThan(early[0]!.scale)
    expect(early[2]!.y).toBeGreaterThan(early[0]!.y)
    for (const f of at(0.3)) {
      expect(f.visible).toBe(true)
      expect(f.phase).toBe('dash')
      expect(f.speed).toBe(1)
      /** 车头沿弯道切线向右下 */
      expect(f.tilt).toBeGreaterThan(0.1)
    }
    const later = at(0.4)
    expect(later[2]!.scale).toBeGreaterThan(1.1)
    expect(later[1]!.scale).toBeLessThan(later[2]!.scale)
    expect(later[0]!.x).toBeLessThan(later[1]!.x)
  })

  it('⭐ 0.57s 后三车全部出画，0.70s 起从右侧沿同一条弯道冲向左上/中央', () => {
    for (const t of [0.58, 0.65]) {
      const fs = rankFramesAt(t)
      expect(fs.every((f) => !f.visible)).toBe(true)
      expect(fs.every((f) => f.phase === 'gap')).toBe(true)
    }
    const at = (t: number) => rankFramesAt(t)
    /** 0.8s 时红 / 黄已进画，蓝还略在右侧画外；0.85s 三车都已入画 */
    expect(at(0.8).filter((f) => f.visible).length).toBe(2)
    for (const f of at(0.85)) {
      expect(f.visible).toBe(true)
      expect(f.phase).toBe('return')
      expect(f.dir).toBe(-1)
      expect(f.x).toBeGreaterThan(75)
      /** 车头朝左上：y 分量向上（tilt > 0 且 dir=-1 镜像后指向左上） */
      expect(Math.sin(f.tilt)).toBeGreaterThan(0)
    }
    /** 0.85 → 1.3：三车的 x / y 都往左上收拢（不是切回水平横轨） */
    for (let i = 0; i < 3; i++) {
      expect(at(1.3)[i]!.x).toBeLessThan(at(0.85)[i]!.x)
      expect(at(1.3)[i]!.y).toBeLessThan(at(0.85)[i]!.y)
    }
    /** 0.85s 三车沿同一透视带：各自处在不同 s，大小不同（不是三个固定大小） */
    expect(new Set(at(0.85).map((f) => f.scale.toFixed(2))).size).toBe(3)
    /** 1.3s 落在同一弯道的三个 baseS 上（继续用同一透视角度，不是另画三条横轨） */
    for (const [i, f] of at(1.3).entries()) {
      const pose = rankCornerPoseAt(RANK_CARS[i]!.baseS, RANK_CARS[i]!.cornerLane)
      expect(f.x).toBeCloseTo(pose.x, 5)
      expect(f.y).toBeCloseTo(pose.y, 5)
      expect(f.scale).toBeCloseTo(pose.scale, 5)
      expect(f.phase).toBe('weave')
    }
  })

  it('⭐ 并行阶段一前一后交错：2.3s 红在左上、黄在中、蓝在右下；2.8s 前后倒过来', () => {
    const at = (t: number) => rankFramesAt(t)
    const a = at(2.3)
    expect(a.map((f) => Math.round(f.x))).toEqual([42, 52, 63])
    expect(a[0]!.scale).toBeLessThan(a[1]!.scale)
    expect(a[1]!.scale).toBeLessThan(a[2]!.scale)
    expect(a[0]!.y).toBeLessThan(a[1]!.y)
    expect(a[1]!.y).toBeLessThan(a[2]!.y)
    /** 过了半个周期，前后顺序倒过来（交错，而不是三辆一起左右平移） */
    const b = at(2.8)
    expect(b[0]!.x).toBeGreaterThan(b[1]!.x)
    expect(b[1]!.x).toBeGreaterThan(b[2]!.x)
    /** 仍在同一弯道上，始终朝左上；并一直在画面中间 */
    for (let t = RANK_TIMING.weaveStart; t <= 4.4; t += 0.04) {
      for (const f of at(t)) {
        expect(f.visible).toBe(true)
        expect(f.dir).toBe(-1)
        expect(f.tilt).toBeGreaterThan(0.2)
        expect(f.x - 24.5 * f.scale).toBeGreaterThanOrEqual(0)
        expect(f.x + 24.5 * f.scale).toBeLessThanOrEqual(100)
        expect(f.scale).toBeGreaterThan(0.88)
        expect(f.scale).toBeLessThan(1.05)
      }
    }
  })

  it('⭐ 按钮出现（2.6s）后运动没有停：前后两帧还在变', () => {
    const before = rankFramesAt(2.6)
    const after = rankFramesAt(2.7)
    expect(before.some((f, i) => Math.abs(f.x - after[i]!.x) > 0.5)).toBe(true)
    expect(RANK_DURATION_MS).toBe(2600)
    expect(RANK_SETTLED_MS).toBeGreaterThan(RANK_TIMING.weaveStart * 1000)
    expect(RANK_SETTLED_MS).toBeLessThan(RANK_DURATION_MS)
  })

  it('并行段的速度 / 水花强度大于 0，空镜时没有误画水花', () => {
    for (const f of rankFramesAt(2.3)) {
      expect(f.weave).toBeGreaterThan(0.99)
      expect(f.speed).toBeGreaterThan(0.25)
    }
    for (const f of rankFramesAt(0.65)) expect(f.speed).toBe(0)
  })
})
