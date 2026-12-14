/**
 * ⭐ 排名提示候选 · 奖杯（Canvas 场景 `trophy`）的 **2D 备用实现**。
 * ⚠️ flow-modal 的 `trophy` step 已用 `trophy3d-stage` 的 WebGL 3D；本文件不再接在业务流程里，
 *    只在 `canvas-stage` 直接调用 scene='trophy' 时使用（时长 / 音效仍是 registry 中的同一份）。
 *
 * 外形来自用户 2026-12-14 给的参考图：从原图逐像素描出矢量轮廓（见 trophy-shapes.ts），
 * 保留**原图的斜侧透视角度**——约 18° 向右下倾、非对称双耳、杯盖 / 杯身 / 底座的 3D 轮廓，
 * 不再自己另画一个对称的「奖杯图标」。
 *
 * 画法对齐火焰：颜色归并成 5 个平涂色（金 / 亮金 / 奶白 / 棕 / 浅棕），小面积碎阴影、
 * 碎高光与底座上方的大高光都已剪掉；轮廓经 RDP 简化后再用两轮 Chaikin 角切磨圆。
 * **无渐变、无模糊、无位图**；3D 特征由色块与 clip 出的明暗面 / 内壁 / 底座三面表达。
 *
 * 动画（用户 2026-12-14 定）：
 *   · 0–0.55s  奖杯从中心点 backOut 放大（0.16 → 1，过冲后落定）
 *   · 0.55s 起 原地上下飘动（±1.7 逻辑单位 / 1.6s 周期），不再改变大小 / 斜角
 *   · 两侧 6 颗星星 / 圆点从 0.32s 起错峰出现，之后缩放 + 透明度循环闪烁
 *
 * 画布透明：只画奖杯、星星和底部阴影，底色由 flow-modal 的 theme（TROPHY_BG，深紫）给。
 * 底部椭圆投影是唯一允许的柔边：用径向透明渐变画黑色椭圆，随奖杯飘动改变大小 / 深浅 / 位置。
 * 本文件不碰任何 `wx.*` / 组件 API，浏览器 / vitest 可共用同一份纯绘制函数。
 */
import { backOut, clamp01, smoothstep } from './math'
import { TROPHY_SHAPES, TROPHY_SILHOUETTE, type TrophyLoop } from './trophy-shapes'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 奖杯主题：紫色底 + 暖白字（用户 2026-12-15 定：#8A38F5） */
export const TROPHY_BG = '#8A38F5'
export const TROPHY_FG = '#FFF3D8'
/** 场景总时长（ms）：0.55s 放大完，之后持续飘动 / 闪烁；按钮等到整段落定再出现 */
export const TROPHY_DURATION_MS = 1400
/** 静态预览取的落定帧（ms）：缩放已结束、已起飘，星星刚全部亮起 */
export const TROPHY_SETTLED_MS = 700

/** 参考图的斜侧透视角度（弧度；描摹时已把整座奖杯按它反向转回，渲染时再转回去） */
export const TROPHY_TILT = 0.32
/** 描摹坐标已经按参考图缩放；奖杯与周围星星一起缩到 0.8 */
export const TROPHY_ART_SCALE = 0.8

export const TROPHY_TIMING = {
  /** 从中心放大到落定的时长（秒） */
  popEnd: 0.55,
  /** 落定后上下飘的振幅（逻辑单位）与周期（秒） */
  floatAmp: 1.7,
  floatPeriod: 1.6,
  /** 飘动从 0 渐起，不从 0 突然有速度 */
  floatRamp: 0.25,
} as const

/** 奖杯下方（画布下部）的黑色椭圆投影：落定后、未飘动时的基准几何 */
export const TROPHY_SHADOW = {
  x: 47.8,
  y: 82.6,
  rx: 15.5,
  ry: 3.3,
  alpha: 0.55,
} as const

/** 星空用色：来自描摹时的金 / 奶白平涂色板 */
const STAR_GOLD = '#FDE124'
const STAR_CREAM = '#FDF3C9'
/** 剪影底色 = 描摹里面积最大的金色（main 类） */
const BODY_GOLD = '#FBB911'

export interface TrophyMotion {
  /** 0–1 的放大进度（1 = 放大结束） */
  grow: number
  /** 渲染用的整体缩放（已乘 TROPHY_ART_SCALE） */
  scale: number
  /** 落定后的上下浮动偏移（逻辑单位；向上为负） */
  bob: number
  /** 斜侧透视角度，全程不变 */
  tilt: number
}

/** 某一时刻奖杯的整体姿态（纯函数；测试据此核对缩放 / 定格 / 浮动） */
export function trophyMotionAt(t: number): TrophyMotion {
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  const grow = clamp01(time / TROPHY_TIMING.popEnd)
  const eased = grow < 1 ? 0.16 + 0.84 * backOut(grow) : 1
  const e = time - TROPHY_TIMING.popEnd
  const bob =
    e <= 0
      ? 0
      : TROPHY_TIMING.floatAmp *
        Math.sin((Math.PI * 2 * e) / TROPHY_TIMING.floatPeriod) *
        smoothstep(0, TROPHY_TIMING.floatRamp, e)
  return { grow, scale: TROPHY_ART_SCALE * eased, bob, tilt: TROPHY_TILT }
}

export interface TrophySpark {
  id: string
  x: number
  y: number
  /** 4 角星的外半径 / 圆点的半径（逻辑单位） */
  size: number
  kind: 'star' | 'dot'
  color: string
  /** 闪烁的相位与周期（秒） */
  phase: number
  period: number
  /** 从入场算起第几秒冒出来 */
  appearAt: number
  rotation: number
}

export interface TrophyShadow {
  x: number
  y: number
  rx: number
  ry: number
  /** 渐变中心的不透明度（0–1） */
  alpha: number
}

/**
 * 奖杯下方椭圆投影在某一时刻的几何（纯函数）。
 * 与奖杯的「缩放出场 + 上下飘」同步：出场时由小到大、由淡到深；
 * 飘低（bob 正值）时更大更深，飘高（bob 负值）时更小更浅，并跟着轻微上下移动。
 */
export function trophyShadowAt(t: number): TrophyShadow {
  const motion = trophyMotionAt(t)
  const presence = clamp01(motion.scale / TROPHY_ART_SCALE)
  const lift = motion.bob / TROPHY_TIMING.floatAmp
  return {
    x: TROPHY_SHADOW.x,
    y: TROPHY_SHADOW.y + motion.bob * 0.45,
    rx: TROPHY_SHADOW.rx * presence * (1 + lift * 0.08),
    ry: TROPHY_SHADOW.ry * presence * (1 + lift * 0.12),
    alpha: TROPHY_SHADOW.alpha * presence * (1 + lift * 0.18),
  }
}

/**
 * 两侧的星星 / 小圆点：位置、大小都按参考图的连通域换算（K=.148, anchor=347/346）。
 * 左上是两颗星 + 小圆点，右下是两颗星 + 较大的圆点 —— 保留原图的错落构图。
 */
export const TROPHY_SPARKS: readonly TrophySpark[] = [
  { id: 'left-big', x: 17.96, y: 33.35, size: 3.6, kind: 'star', color: STAR_GOLD, phase: 0.1, period: 1.05, appearAt: 0.32, rotation: -0.2 },
  { id: 'left-small', x: 18.33, y: 47.19, size: 2.05, kind: 'star', color: STAR_CREAM, phase: 1.4, period: 0.95, appearAt: 0.44, rotation: 0.12 },
  { id: 'left-dot', x: 11.0, y: 42.3, size: 1.05, kind: 'dot', color: STAR_CREAM, phase: 0.7, period: 0.8, appearAt: 0.52, rotation: 0 },
  { id: 'right-big', x: 86.85, y: 70.2, size: 3.28, kind: 'star', color: STAR_GOLD, phase: 0.8, period: 1.15, appearAt: 0.36, rotation: 0.24 },
  { id: 'right-small', x: 76.05, y: 71.09, size: 1.8, kind: 'star', color: STAR_CREAM, phase: 2.1, period: 1.0, appearAt: 0.48, rotation: -0.12 },
  { id: 'right-dot', x: 87.52, y: 59.69, size: 1.65, kind: 'dot', color: STAR_CREAM, phase: 1.6, period: 0.85, appearAt: 0.56, rotation: 0 },
]

export interface TrophySparkView extends TrophySpark {
  /** 当前半径（含出场回弹 + 闪烁） */
  radius: number
  /** 当前整体透明度（0 = 还没出现 / 已消失） */
  alpha: number
}

/** 所有星星在某时刻的大小 / 透明度（纯函数）：分时出现 + 缩放 + 透明度循环闪烁 */
export function trophySparksAt(t: number): TrophySparkView[] {
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  return TROPHY_SPARKS.map((spark) => {
    const local = time - spark.appearAt
    if (local < 0) return { ...spark, radius: 0, alpha: 0 }
    const appear = local < 0.3 ? backOut(clamp01(local / 0.3)) : 1
    const wave = 0.5 + 0.5 * Math.sin((Math.PI * 2 * local) / spark.period + spark.phase)
    return {
      ...spark,
      radius: spark.size * appear * (0.68 + 0.32 * wave),
      alpha: clamp01(appear * (0.58 + 0.42 * wave)),
    }
  })
}

/** 4 角闪星（参考图周围的小星星）：内外半径交替的 8 边形 */
function star4Path(ctx: Ctx, cx: number, cy: number, r: number, rot: number): void {
  const inner = r * 0.28
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * Math.PI) / 4
    const rr = i % 2 === 0 ? r : inner
    const x = cx + Math.cos(a) * rr
    const y = cy + Math.sin(a) * rr
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

/** 闭合多边形的 Chaikin 角切：每轮把每条边换成 1/4 / 3/4 两点，反复后越来越圆润 */
function chaikinClosed(loop: TrophyLoop, iterations: number): TrophyLoop {
  let pts = loop
  for (let it = 0; it < iterations; it++) {
    const n = pts.length
    if (n < 3) break
    const next: TrophyLoop = []
    for (let i = 0; i < n; i++) {
      const a = pts[i]!
      const b = pts[(i + 1) % n]!
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25])
      next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75])
    }
    pts = next
  }
  return pts
}

/**
 * 把描摹出来的一组环（外轮廓正绕向 + 洞反绕向）合成一条平滑路径：
 * 每段先做两轮 Chaikin 角切（顶点加密 4 倍），再按顺滑折线闭合。
 * 这样重复 2–3 次的尖角都会被磨圆，而把手洞仍由 nonzero 绕向自动抠掉。
 */
function traceLoops(ctx: Ctx, loops: TrophyLoop[]): void {
  ctx.beginPath()
  for (const loop of loops) {
    const pts = chaikinClosed(loop, 2)
    if (pts.length === 0) continue
    ctx.moveTo(pts[0]![0], pts[0]![1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1])
    ctx.closePath()
  }
}

/**
 * 底部椭圆投影：把单位圆按 (rx, ry) 缩放成椭圆，再铺径向透明渐变做柔边。
 * 这是全场唯一的渐变（只属于投影本身）；奖杯和星星仍是硬边平涂。
 */
function drawTrophyShadow(ctx: Ctx, time: number): void {
  const shadow = trophyShadowAt(time)
  if (shadow.alpha <= 0 || shadow.rx <= 0 || shadow.ry <= 0) return
  ctx.save()
  ctx.translate(shadow.x, shadow.y)
  ctx.scale(shadow.rx, shadow.ry)
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  gradient.addColorStop(0, `rgba(0, 0, 0, ${shadow.alpha.toFixed(3)})`)
  gradient.addColorStop(0.55, `rgba(0, 0, 0, ${(shadow.alpha * 0.55).toFixed(3)})`)
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(0, 0, 1, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/**
 * 奖杯本体：**逐块描摹的平涂色**（局部坐标，尚未乘动画的缩放 / 摆动）。
 * 先铺 5 色剪影的底色，再依次叠上其余 4 类色块（main 类就是剪影底色，可跳过）。
 * 同一色块的多个环（含反向的洞）放在一条 path 里，用 Canvas 默认的 nonzero 填充自动挖洞。
 */
function drawTrophyLocal(ctx: Ctx, fade: number): void {
  ctx.save()
  ctx.globalAlpha = fade
  traceLoops(ctx, TROPHY_SILHOUETTE)
  ctx.fillStyle = BODY_GOLD
  ctx.fill()
  for (const shape of TROPHY_SHAPES) {
    if (shape.name === 'main') continue
    traceLoops(ctx, shape.loops)
    ctx.fillStyle = shape.color
    ctx.fill()
  }
  ctx.restore()
}

/** 画一帧。canvas 保持透明：只画描摹奖杯（含斜侧透视）和两边的闪星，配色由 theme 给。 */
export function drawTrophy(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  /** 兼容场景签名；本场景的描摹坐标已经适配 100×100 画布 */
  _bodyBox = Math.min(w, h),
  fade = 1,
): void {
  const u = Math.min(w, h) / 100
  if (!Number.isFinite(u) || u <= 0) return
  const time = Math.max(0, Number.isFinite(t) ? t : 0)
  const motion = trophyMotionAt(time)

  ctx.save()
  ctx.translate((w - 100 * u) / 2, (h - 100 * u) / 2)
  ctx.scale(u, u)
  ctx.globalAlpha = fade

  /** 画布下部的椭圆投影：先画在奖杯后面；它随奖杯的缩放 / 上下飘同步变化 */
  drawTrophyShadow(ctx, time)

  /** 从画面正中心放大；描摹坐标反转过 TILT，这里再转回原图的斜侧角度 */
  ctx.save()
  ctx.translate(50, 50 + motion.bob)
  ctx.scale(motion.scale, motion.scale)
  ctx.rotate(motion.tilt)
  /** 描摹坐标以画布中心为基准；rotate 绕原点，这里先把中心挪回原点再旋转 */
  ctx.translate(-50, -50)
  drawTrophyLocal(ctx, 1)
  ctx.restore()

  /** 两边的星星 / 圆点也按 0.8 缩，和奖杯一起向中心收；不跟奖杯旋转，分时出现后循环闪烁 */
  ctx.save()
  ctx.translate(50, 50)
  ctx.scale(TROPHY_ART_SCALE, TROPHY_ART_SCALE)
  ctx.translate(-50, -50)
  for (const spark of trophySparksAt(time)) {
    if (spark.alpha <= 0 || spark.radius <= 0) continue
    ctx.save()
    ctx.globalAlpha = fade * spark.alpha
    ctx.fillStyle = spark.color
    if (spark.kind === 'dot') {
      ctx.beginPath()
      ctx.arc(spark.x, spark.y, spark.radius, 0, Math.PI * 2)
      ctx.fill()
    } else {
      star4Path(ctx, spark.x, spark.y, spark.radius, spark.rotation + 0.08 * Math.sin(time * 2.2 + spark.phase))
      ctx.fill()
    }
    ctx.restore()
  }
  ctx.restore()

  ctx.restore()
}
