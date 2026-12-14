import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  TROPHY_ART_SCALE,
  TROPHY_BG,
  TROPHY_SHADOW,
  TROPHY_DURATION_MS,
  TROPHY_FG,
  TROPHY_SETTLED_MS,
  TROPHY_SPARKS,
  TROPHY_TIMING,
  TROPHY_TILT,
  trophyMotionAt,
  trophyShadowAt,
  trophySparksAt,
} from './trophy-draw'
import { TROPHY_SHAPES, TROPHY_SILHOUETTE } from './trophy-shapes'
import { canvasSceneOf } from './scenes'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const SRC = readFileSync(DIR + 'trophy-draw.ts', 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\/\/[^\n]*/g, ' ')
const SCENES = readFileSync(DIR + 'scenes.ts', 'utf-8')
const TRACE_SRC = readFileSync(DIR + 'trophy-shapes.ts', 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\/\/[^\n]*/g, ' ')

/**
 * ⭐ 奖杯动画守门：用户要「2D 化但保留参考图的透视角度」。
 *   · 倾斜角不能丢：全程同一个 TROPHY_TILT，绘制时整体 rotate
 *   · 从中心放大：scale 从 0.16 起，有回弹但没有位移
 *   · 定格后只上下飘：popEnd 之后 scale / tilt 恒定，bob 周期往复
 *   · 两边星星：左右各 3 个，分时出现，之后大小 / 透明度循环变化
 */
describe('trophy 场景注册与画风', () => {
  it('⭐ 一段代码：干画 + 1.4s 时长 + 0.7s 静态预览 + 0ms 奖杯音效', () => {
    const scene = canvasSceneOf('trophy')
    expect(scene?.durationMs).toBe(TROPHY_DURATION_MS)
    expect(scene?.settledMs).toBe(TROPHY_SETTLED_MS)
    expect(scene?.sounds).toEqual([{ at: 0, src: '/assets/trophy.wav' }])
    expect(typeof scene?.draw).toBe('function')
    expect(SCENES).toContain('trophy: TROPHY')
  })

  it('⭐ 紫底 #8A38F5 + 平涂奖杯；只有底部投影用径向柔边，canvas 不铺背景', () => {
    expect(TROPHY_BG).toBe('#8A38F5')
    expect(TROPHY_FG).toBe('#FFF3D8')
    expect(SRC).not.toContain('createLinearGradient')
    expect(SRC.match(/createRadialGradient/g)).toHaveLength(1)
    expect(SRC).toContain('drawTrophyShadow')
    expect(SRC).not.toContain('shadowBlur')
    expect(SRC).not.toContain('wx.')
    expect(SRC).not.toContain('Component(')
    expect(SRC).toContain('export function drawTrophy')
    /** 透明画布：不往整块 100×100 的背景铺色 */
    expect(SRC).not.toContain('fillRect(0, 0, 100, 100)')
    expect(SRC).not.toContain('paintNight')
  })

  it('⭐ 准确描摹外形并磨平：三环剪影（含两只耳朵的洞）+ 5 色平涂 + 剪掉碎高光', () => {
    const signedArea = (loop: Array<[number, number]>): number =>
      loop.reduce((sum, p, i) => {
        const q = loop[(i + 1) % loop.length]!
        return sum + p[0] * q[1] - q[0] * p[1]
      }, 0) / 2
    expect(TROPHY_SILHOUETTE).toHaveLength(3)
    expect(TROPHY_SILHOUETTE.filter((l) => signedArea(l) < 0)).toHaveLength(2)
    expect(TROPHY_SHAPES.map((s) => s.name)).toEqual(['main', 'light', 'cream', 'brown', 'blight'])
    /** 大轮廓 + 明暗块都是逐像素从原图描出来的，不是另画一个对称图标 */
    expect(TROPHY_SILHOUETTE.reduce((n, l) => n + l.length, 0)).toBeGreaterThan(80)
    /** 剪掉碎阴影 / 高光：明暗块只剩 21 条环 */
    expect(TROPHY_SHAPES.reduce((n, s) => n + s.loops.length, 0)).toBe(21)
    expect(TROPHY_SHAPES.reduce((n, s) => n + s.loops.reduce((m, l) => m + l.length, 0), 0)).toBeLessThan(350)
    expect(SRC).toContain('traceLoops(ctx, TROPHY_SILHOUETTE)')
    expect(SRC).toContain('TROPHY_SHAPES')
    /** 折线经两轮 Chaikin 角切磨平，不再是多边形毛刺 */
    expect(SRC).toContain('chaikinClosed(loop, 2)')
    /** 白 / 深色不得再被另加回去（5 色以外没有内壁暗色） */
    expect(SRC).not.toContain('MOUTH')
    expect(TRACE_SRC).not.toContain('createLinearGradient')
  })

  it('⭐ 保留透视角度：整体倾斜角非 0，画的时候 rotate(motion.tilt)', () => {
    expect(TROPHY_TILT).toBeGreaterThan(0.25)
    expect(TROPHY_TILT).toBeLessThan(0.4)
    expect(SRC).toContain('ctx.rotate(motion.tilt)')
    /** 原图轮廓描摹后按 TILT 反向转回，渲染时再 rotate 回去 → 透视角度与原图一致 */
    expect(SRC).toContain('traceLoops(ctx, TROPHY_SILHOUETTE)')
    expect(SRC).toContain('star4Path')
    expect(TRACE_SRC).toContain('TROPHY_SILHOUETTE')
    expect(TRACE_SRC).toContain('TROPHY_SHAPES')
  })
})

describe('trophy 动画：中心放大 → 上下飘 → 星星闪烁', () => {
  it('⭐ 放大：0 时很小，0.3s 过冲 > 落定尺寸，0.55s 回到 1 倍并从此定格', () => {
    const start = trophyMotionAt(0)
    const mid = trophyMotionAt(0.3)
    const settled = trophyMotionAt(TROPHY_TIMING.popEnd)
    expect(start.scale).toBeLessThan(TROPHY_ART_SCALE * 0.2)
    expect(mid.scale).toBeGreaterThan(settled.scale)
    expect(settled.scale).toBeCloseTo(TROPHY_ART_SCALE, 5)
    for (const t of [0.7, 0.9, 1.4, 2.5, 4.8]) {
      expect(trophyMotionAt(t).scale).toBeCloseTo(TROPHY_ART_SCALE, 5)
      expect(trophyMotionAt(t).grow).toBe(1)
    }
  })

  it('⭐ 定格后只上下飘：0.55s 时 bob=0，之后正 / 负往复，倾斜角全程不变', () => {
    expect(trophyMotionAt(TROPHY_TIMING.popEnd).bob).toBeCloseTo(0, 6)
    expect(trophyMotionAt(0.9).bob).toBeGreaterThan(1.5)
    expect(trophyMotionAt(1.6).bob).toBeLessThan(-1)
    /** 半个周期是一上一下，数值有正有负 */
    expect(trophyMotionAt(2.5).bob).toBeGreaterThan(1.5)
    for (const t of [0, 0.32, 0.55, 1.4, 3.3]) {
      expect(trophyMotionAt(t).tilt).toBe(TROPHY_TILT)
    }
  })

  it('⭐ 两边各 3 颗星星 / 圆点：0.3s 前未出现，0.7s 全部可见，之后闪烁', () => {
    expect(TROPHY_SPARKS.filter((s) => s.x < 30)).toHaveLength(3)
    expect(TROPHY_SPARKS.filter((s) => s.x > 70)).toHaveLength(3)
    expect(TROPHY_SPARKS.filter((s) => s.kind === 'star')).toHaveLength(4)
    expect(TROPHY_SPARKS.filter((s) => s.kind === 'dot')).toHaveLength(2)
    expect(trophySparksAt(0.3).every((s) => s.alpha === 0)).toBe(true)
    expect(trophySparksAt(0.7).every((s) => s.alpha > 0.4 && s.radius > 1)).toBe(true)
    /** 不是静态贴图：同一颗星在连续时刻的半径 / 透明度会变化（循环闪烁） */
    const leftBig = [0.65, 0.75, 0.85, 0.95, 1.05, 1.15].map(
      (t) => trophySparksAt(t).find((s) => s.id === 'left-big')!,
    )
    expect(new Set(leftBig.map((s) => s.radius.toFixed(2))).size).toBeGreaterThan(2)
    expect(new Set(leftBig.map((s) => s.alpha.toFixed(2))).size).toBeGreaterThan(1)
  })

  it('⭐ 0.8 缩放 + 底部椭圆柔边投影：随奖杯飘低变大变深、飘高变小变浅', () => {
    expect(TROPHY_ART_SCALE).toBeCloseTo(0.8, 6)
    /** 星星绘制也用同一个 0.8 缩放包起来（与奖杯一起向中心收） */
    expect(SRC).toContain('ctx.scale(TROPHY_ART_SCALE, TROPHY_ART_SCALE)')
    const start = trophyShadowAt(0)
    const rest = trophyShadowAt(TROPHY_TIMING.popEnd)
    const low = trophyShadowAt(0.9)
    const high = trophyShadowAt(1.6)
    /** 投影在画布下部、是横向拉长的椭圆；出场时先小 / 淡 */
    expect(rest.x).toBe(TROPHY_SHADOW.x)
    expect(rest.y).toBeGreaterThan(78)
    expect(rest.y).toBeLessThan(90)
    expect(rest.rx).toBeGreaterThan(rest.ry * 2)
    expect(start.alpha).toBeLessThan(rest.alpha * 0.3)
    /** 奖杯飘低（bob 正）时投影跟着下移、变大、变深；飘高时反过来 */
    expect(low.y).toBeGreaterThan(high.y)
    expect(low.rx).toBeGreaterThan(high.rx)
    expect(low.ry).toBeGreaterThan(high.ry)
    expect(low.alpha).toBeGreaterThan(high.alpha)
    expect(SRC).toContain('drawTrophyShadow(ctx, time)')
  })
})
