import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  TROPHY_ART_SCALE,
  TROPHY_BG,
  TROPHY_DURATION_MS,
  TROPHY_FG,
  TROPHY_SETTLED_MS,
  TROPHY_SPARKS,
  TROPHY_TIMING,
  TROPHY_TILT,
  trophyMotionAt,
  trophySparksAt,
} from './trophy-draw'
import { canvasSceneOf } from './scenes'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const SRC = readFileSync(DIR + 'trophy-draw.ts', 'utf-8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\/\/[^\n]*/g, ' ')
const SCENES = readFileSync(DIR + 'scenes.ts', 'utf-8')

/**
 * ⭐ 奖杯动画守门：用户要「2D 化但保留参考图的透视角度」。
 *   · 倾斜角不能丢：全程同一个 TROPHY_TILT，绘制时整体 rotate
 *   · 从中心放大：scale 从 0.16 起，有回弹但没有位移
 *   · 定格后只上下飘：popEnd 之后 scale / tilt 恒定，bob 周期往复
 *   · 两边星星：左右各 3 个，分时出现，之后大小 / 透明度循环变化
 */
describe('trophy 场景注册与画风', () => {
  it('⭐ 一段代码：干画 + 1.4s 时长 + 0.7s 静态预览 + 无音效', () => {
    const scene = canvasSceneOf('trophy')
    expect(scene?.durationMs).toBe(TROPHY_DURATION_MS)
    expect(scene?.settledMs).toBe(TROPHY_SETTLED_MS)
    expect(scene?.sounds).toEqual([])
    expect(typeof scene?.draw).toBe('function')
    expect(SCENES).toContain('trophy: TROPHY')
  })

  it('⭐ 平涂火焰 / 饼干色系 + 深梅主题；无渐变高光，canvas 不铺背景', () => {
    expect(TROPHY_BG).toBe('#2B142C')
    expect(TROPHY_FG).toBe('#FFF3D8')
    expect(SRC).not.toContain('createLinearGradient')
    expect(SRC).not.toContain('createRadialGradient')
    expect(SRC).not.toContain('rgba(')
    expect(SRC).not.toContain('shadowBlur')
    expect(SRC).not.toContain('wx.')
    expect(SRC).not.toContain('Component(')
    expect(SRC).toContain('export function drawTrophy')
    /** 透明画布：不往整块 100×100 的背景铺色 */
    expect(SRC).not.toContain('fillRect(0, 0, 100, 100)')
    expect(SRC).not.toContain('paintNight')
  })

  it('⭐ 用 2D 平涂色块画 3D 体积：clip 亮暗面 + 多层轮廓 / 底座三面', () => {
    expect(SRC).toContain('traceBowl')
    expect(SRC).toContain('traceHandle')
    expect(SRC).toContain('ctx.clip()')
    expect(SRC).toContain('GOLD_SHADE')
    expect(SRC).toContain('BROWN_TOP')
    expect(SRC).toContain('BROWN_LIGHT')
    /** 原图没有杯口开洞：不给内口 / 内壁配深色，顶盖只由闭合的金色椭圆组成 */
    expect(SRC).not.toContain('MOUTH')
    expect(SRC).toContain('ellipsePath(ctx, 0, -22.0, 22.8, 5.7)')
    expect(SRC).not.toContain('ellipsePath(ctx, 0, -22.4, 18.2, 3.7)')
  })

  it('⭐ 保留透视角度：整体倾斜角非 0，画的时候 rotate(motion.tilt)', () => {
    expect(TROPHY_TILT).toBeGreaterThan(0.25)
    expect(TROPHY_TILT).toBeLessThan(0.4)
    expect(SRC).toContain('ctx.rotate(motion.tilt)')
    /** 3D 化 2D 时留下的透视锚点：杯口椭圆 + 双耳弧 + 有厚度的底座 */
    expect(SRC).toContain('ellipsePath')
    expect(SRC).toContain('GOLD_DEEP')
    expect(SRC).toContain('BROWN_LIGHT')
    expect(SRC).toContain('star5Path')
    expect(SRC).toContain('star4Path')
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
})
