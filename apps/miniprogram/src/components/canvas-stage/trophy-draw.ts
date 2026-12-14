/**
 * ⭐ 排名提示候选 · 奖杯（Canvas 场景 `trophy`）。
 *
 * 参考用户 2026-12-14 给的立体金色奖杯：**2D 平涂化但保留原来的斜侧透视角度**——
 * 整座奖杯向右倾约 18°，保留杯口椭圆、双耳、带厚度的底座与斜着的黄牌。
 * 画法对齐火焰：金色 3–4 个平涂色 + 棕色 3 个平涂色 + 奶白；**只用硬边色块的亮面 / 暗面 /
 * 厚度 / 内壁，不用渐变、模糊或位图**——用 2D 色块画出 3D 的杯口内凹、圆杯身、管状双耳与底座厚度。
 *
 * 动画（用户 2026-12-14 定）：
 *   · 0–0.55s  奖杯从中心点 backOut 放大（0.16 → 1，过冲后落定）
 *   · 0.55s 起 原地上下飘动（±1.7 逻辑单位 / 1.6s 周期），不再改变大小 / 斜角
 *   · 两侧 6 颗星星 / 圆点从 0.32s 起错峰出现，之后缩放 + 透明度循环闪烁
 *
 * 画布透明：只画奖杯和星星，底色由 flow-modal 的 theme（TROPHY_BG）给。
 * 本文件不碰任何 `wx.*` / 组件 API，浏览器 / vitest 可共用同一份纯绘制函数。
 */
import { backOut, clamp01, smoothstep } from './math'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 奖杯主题：深梅底 + 暖白字（金色在深梅上最跳） */
export const TROPHY_BG = '#2B142C'
export const TROPHY_FG = '#FFF3D8'
/** 场景总时长（ms）：0.55s 放大完，之后持续飘动 / 闪烁；按钮等到整段落定再出现 */
export const TROPHY_DURATION_MS = 1400
/** 静态预览取的落定帧（ms）：缩放已结束、已起飘，星星刚全部亮起 */
export const TROPHY_SETTLED_MS = 700

/** 保留参考图的斜侧透视角度（弧度；向右下倾斜 ≈ 18°） */
export const TROPHY_TILT = 0.32
/** 奖杯本地坐标 → 100×100 画面的整体大小 */
export const TROPHY_ART_SCALE = 0.84

export const TROPHY_TIMING = {
  /** 从中心放大到落定的时长（秒） */
  popEnd: 0.55,
  /** 落定后上下飘的振幅（逻辑单位）与周期（秒） */
  floatAmp: 1.7,
  floatPeriod: 1.6,
  /** 飘动从 0 渐起，不从 0 突然有速度 */
  floatRamp: 0.25,
} as const

/** 平涂色板：金沿用火焰的 3 个主色，棕是饼干色系；没有渐变 / 半透明高光 */
const GOLD = '#FFB636'
const GOLD_LIGHT = '#FFD469'
const GOLD_DEEP = '#FF8F1F'
const GOLD_SHADE = '#F19B21'
const MOUTH = '#D97712'
const MOUTH_DEEP = '#9E4909'
const CREAM = '#FFF3D0'
const BROWN = '#6B4226'
const BROWN_TOP = '#8C5938'
const BROWN_LIGHT = '#B97A47'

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

/** 两侧的星星 / 小圆点：左上是参考图的三颗，右下是三颗（不只是镜像，保留原图错落感） */
export const TROPHY_SPARKS: readonly TrophySpark[] = [
  { id: 'left-big', x: 14.5, y: 35, size: 5.2, kind: 'star', color: GOLD_LIGHT, phase: 0.1, period: 1.05, appearAt: 0.32, rotation: -0.2 },
  { id: 'left-small', x: 9.8, y: 52, size: 2.9, kind: 'star', color: CREAM, phase: 1.4, period: 0.95, appearAt: 0.44, rotation: 0.12 },
  { id: 'left-dot', x: 6.8, y: 44.5, size: 1.05, kind: 'dot', color: CREAM, phase: 0.7, period: 0.8, appearAt: 0.52, rotation: 0 },
  { id: 'right-big', x: 89.5, y: 63.5, size: 5.6, kind: 'star', color: GOLD_LIGHT, phase: 0.8, period: 1.15, appearAt: 0.36, rotation: 0.24 },
  { id: 'right-small', x: 80.5, y: 81, size: 2.9, kind: 'star', color: CREAM, phase: 2.1, period: 1.0, appearAt: 0.48, rotation: -0.12 },
  { id: 'right-dot', x: 92.2, y: 53.5, size: 1.05, kind: 'dot', color: CREAM, phase: 1.6, period: 0.85, appearAt: 0.56, rotation: 0 },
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

function ellipsePath(ctx: Ctx, cx: number, cy: number, rx: number, ry: number): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(rx, ry)
  ctx.beginPath()
  ctx.arc(0, 0, 1, 0, Math.PI * 2)
  ctx.restore()
}

function roundedRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
  ctx.lineTo(x + w, y + h - rr)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
  ctx.lineTo(x + rr, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
  ctx.lineTo(x, y + rr)
  ctx.quadraticCurveTo(x, y, x + rr, y)
  ctx.closePath()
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

/** 杯身上的 5 角星（奶白平涂） */
function star5Path(ctx: Ctx, cx: number, cy: number, r: number, rot: number): void {
  const inner = r * 0.45
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = rot - Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 === 0 ? r : inner
    const x = cx + Math.cos(a) * rr
    const y = cy + Math.sin(a) * rr
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

/** 双耳的路径（sx = 1 右耳，-1 左耳；绘图时只用路径，不 fill） */
function traceHandle(ctx: Ctx, sx: number): void {
  ctx.beginPath()
  ctx.moveTo(sx * 20.3, -14)
  ctx.bezierCurveTo(sx * 32.6, -19.5, sx * 38.2, -3.5, sx * 30.6, 4.6)
  ctx.bezierCurveTo(sx * 27.6, 8.2, sx * 23.3, 7.8, sx * 20.4, 5)
}

/** 杯身的闭合轮廓（宽口 → 收腰 → 圆底）；裁切明暗面时也用这一条 */
function traceBowl(ctx: Ctx): void {
  ctx.beginPath()
  ctx.moveTo(-21.5, -20)
  ctx.bezierCurveTo(-21, -4, -14.3, 5.7, -4.5, 10.4)
  ctx.quadraticCurveTo(0, 12, 4.5, 10.4)
  ctx.bezierCurveTo(14.3, 5.7, 21, -4, 21.5, -20)
  ctx.closePath()
}

function polygonPath(ctx: Ctx, pts: Array<[number, number]>): void {
  ctx.beginPath()
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i]![0], pts[i]![1])
    else ctx.lineTo(pts[i]![0], pts[i]![1])
  }
  ctx.closePath()
}

/**
 * 奖杯本体（本地坐标、正向；后面整体 rotate(TROPHY_TILT) 得到参考图的斜侧角度）。
 * 全部体积都用「平涂硬边色块」表达：clip 到杯身 / 杯口里画亮面 / 暗面 / 内壁，没有渐变。
 */
function drawTrophyLocal(ctx: Ctx, fade: number): void {
  ctx.save()
  ctx.globalAlpha = fade
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  /** 双耳：先深橙色粗管做外沿，再叠一根稍窄的金色芯 + 左上偏移，画成圆管而非扁线 */
  for (const sx of [-1, 1]) {
    traceHandle(ctx, sx)
    ctx.strokeStyle = GOLD_DEEP
    ctx.lineWidth = 4.2
    ctx.stroke()
    ctx.save()
    ctx.translate(-0.25, -0.5)
    traceHandle(ctx, sx)
    ctx.strokeStyle = GOLD
    ctx.lineWidth = 2.0
    ctx.stroke()
    ctx.restore()
  }

  /** 棕色底座的顶面（亮）与右侧面（中），先铺在杯身和杯脚后面 —— 做出一块有厚度的 3D 板 */
  ctx.fillStyle = BROWN_TOP
  polygonPath(ctx, [[-15.6, 16], [15.6, 16], [19.1, 12], [-12.1, 12]])
  ctx.fill()
  ctx.fillStyle = BROWN_LIGHT
  polygonPath(ctx, [[15.6, 16], [19.1, 12], [19.1, 27], [15.6, 31]])
  ctx.fill()

  /** 杯脚：短圆柱；右 1/3 一块暗面让它不是一根平条 */
  ctx.fillStyle = GOLD
  roundedRectPath(ctx, -4.4, 8.0, 8.8, 13.5, 4.2)
  ctx.fill()
  ctx.save()
  roundedRectPath(ctx, -4.4, 8.0, 8.8, 13.5, 4.2)
  ctx.clip()
  ctx.fillStyle = GOLD_SHADE
  ctx.fillRect(1.5, 8.0, 3.6, 13.5)
  ctx.restore()

  /** 杯身：先整块主色，再 clip 到杯身里画右侧暗面 / 左上亮面 / 一小块硬边高光 */
  ctx.fillStyle = GOLD
  traceBowl(ctx)
  ctx.fill()
  ctx.save()
  traceBowl(ctx)
  ctx.clip()
  /** 右侧 / 下部的暗面（硬边椭圆被杯身轮廓裁成月牙，不是渐变） */
  ctx.fillStyle = GOLD_SHADE
  ellipsePath(ctx, 14.5, -2.2, 10.8, 23)
  ctx.fill()
  /** 左上的亮面 */
  ctx.fillStyle = GOLD_LIGHT
  ellipsePath(ctx, -12.2, -10.5, 8.6, 17.5)
  ctx.fill()
  /** 一小块硬边高光：离原图 3D 反光更近，但保持平涂、不模糊 */
  ctx.fillStyle = CREAM
  ellipsePath(ctx, -14.2, -13.2, 2.0, 5.2)
  ctx.fill()
  ctx.restore()

  /** 底座正面：深棕圆角面；顶 / 侧面的亮面在上面已经被杯身和杯脚压住，形成前后遮挡 */
  ctx.fillStyle = BROWN
  roundedRectPath(ctx, -19, 16, 38, 15, 4.4)
  ctx.fill()

  /** 斜着的黄牌：先铺右下深金边，再叠浅金面，给出厚度 */
  ctx.fillStyle = GOLD_DEEP
  roundedRectPath(ctx, -9.0, 21.7, 19, 5.4, 2.1)
  ctx.fill()
  ctx.fillStyle = GOLD_LIGHT
  roundedRectPath(ctx, -9.5, 20.8, 19, 5.2, 2.0)
  ctx.fill()

  /** 杯口：先画暗橙的下沿（厚唇），再叠亮金外圈 + 深橙内口 */
  ctx.fillStyle = GOLD_DEEP
  ellipsePath(ctx, 0, -20.7, 23.0, 6.1)
  ctx.fill()
  ctx.fillStyle = GOLD_LIGHT
  ellipsePath(ctx, 0, -22.0, 22.8, 5.7)
  ctx.fill()
  ctx.fillStyle = MOUTH_DEEP
  ellipsePath(ctx, 0, -22.4, 18.2, 3.7)
  ctx.fill()
  /** 内壁：在杯口内画一层偏下的暖橙面，上沿留出深色月牙 → 一眼看出杯口是凹进去的 */
  ctx.save()
  ellipsePath(ctx, 0, -22.4, 18.2, 3.7)
  ctx.clip()
  ctx.fillStyle = MOUTH
  ellipsePath(ctx, 0, -21.7, 16.5, 3.05)
  ctx.fill()
  ctx.restore()

  /** 杯身五角星徽：先压一个向右下偏移的暗面，再叠奶白正面，做出浮雕厚度 */
  ctx.fillStyle = GOLD_DEEP
  star5Path(ctx, 0.85, -7.2, 8.7, 0.02)
  ctx.fill()
  ctx.fillStyle = CREAM
  star5Path(ctx, 0, -8.0, 8.55, 0.02)
  ctx.fill()

  ctx.restore()
}

/** 画一帧。canvas 保持透明：只画奖杯（含斜侧透视）和两边的闪星，配色由 theme 给。 */
export function drawTrophy(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  /** 兼容场景签名；本场景按 100×100 逻辑格自己居中（不依赖 bodyBox） */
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

  /** 从画面正中心放大；全程保持 TROPHY_TILT 的透视角度，不转正 */
  ctx.save()
  ctx.translate(50, 50 + motion.bob)
  ctx.scale(motion.scale, motion.scale)
  ctx.rotate(motion.tilt)
  drawTrophyLocal(ctx, 1)
  ctx.restore()

  /** 两边的星星 / 圆点：单独的像素坐标，不跟奖杯缩放；分时出现后循环闪烁 */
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
}
