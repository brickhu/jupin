/**
 * ⭐ Canvas 火焰的**纯绘制逻辑**（不碰小程序 API，组件只负责建 canvas / 跑 rAF）。
 *
 * 为什么值得单独一个文件：
 *   · 路径解析 + 采样 + 摆动场是纯数学，可以在 vitest 里直接测（见 flame-canvas.test.ts）；
 *   · 同一份代码既能给小程序组件用，也能在浏览器里逐帧截图验收（构建脚本把本文件 bundle 出去）。
 *
 * 画面 = fire.svg 的两层路径（外层 / 内芯+高光）**逐帧重采样**：
 *   · 每个采样点按 y（离火根越远越自由）叠加一组正弦摆动 —— 火焰会像液体一样扭，
 *     这是 CSS 分层图做不到的（CSS 只能整层 scale/rotate）；
 *   · 火光、冲击波、火星、白闪都是 canvas 现画的，可逐帧控透明度与混合模式。
 *
 * ⚠️ 坐标系是 **fire.svg 的 24×24**（不是 rpx）：组件按画布尺寸等比映射，
 *    这样 dpr / 320rpx / 未来换尺寸都不用改这里。
 */

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 外层大火焰（fire.svg 第 1 层） */
export const OUTER_D =
  'M12.5114 23.4581C4.60184 23.4581 2.48853 15.2129 3.44379 9.81057C3.48537 9.57545 3.79357 9.50771 3.92787 9.70515C4.34374 10.3164 4.71382 11.1993 5.32699 11.1227C6.2486 11.0074 6.88709 2.87518 12.3492 0.58698C12.5225 0.51437 12.7039 0.652136 12.6849 0.839073C12.4148 3.48906 14.0059 7.28289 16.8247 7.28289C18.4406 7.28289 19.5462 5.99326 20.0986 4.6981C20.2664 4.30468 20.8413 4.35428 20.9375 4.77104C21.9233 9.04051 24.5586 23.4581 12.5114 23.4581Z'

/** 内芯 + 两粒火星（fire.svg 第 2 层，三个子路径） */
export const INNER_D =
  'M9.73856 15.5075C9.92456 15.3512 10.2069 15.4584 10.2492 15.6977C10.348 16.2575 10.6729 17.2196 11.7388 17.2196C13.0209 17.2196 13.891 13.6916 14.1192 12.654C14.1567 12.4833 14.3231 12.3674 14.4944 12.4022C17.6985 13.0537 19.2564 23.4581 12.2114 23.4581C7.08272 23.4581 8.24461 16.7625 9.73856 15.5075ZM18.4939 4.23999C18.6068 3.35677 16.9945 5.77247 16.9945 5.77247C16.9945 5.77247 18.2237 6.35306 18.4939 4.23999ZM2.24827 17.412C2.28225 17.036 1.79855 16.0293 1.71291 16.4279C1.50792 17.3815 2.21428 17.788 2.24827 17.412Z'

/** 内芯高光（fire.svg 第 3 层） */
export const HIGHLIGHT_D =
  'M15.1489 16.3404C15.0288 15.8393 14.5979 17.0032 14.652 17.4773C14.7062 17.9514 15.4363 17.5393 15.1489 16.3404Z'

export interface FlameSubPath {
  /** 采样后的闭合多边形（24×24 坐标） */
  pts: Array<[number, number]>
  /** 子路径的包围盒面积：用来区分「主体」和「小火星」，小东西不跟着大幅扭 */
  area: number
}

const CMD = /^[MCLZ]$/
const TOKEN = /[MCLZ]|[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/g

function sampleCubic(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  out: Array<[number, number]>,
  steps = 10,
): void {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    out.push([a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3])
  }
}

/** 把一条 SVG path 的 d 解析成若干采样多边形（只认小程序这边会出现的 M/L/C/Z） */
export function parsePath(d: string): FlameSubPath[] {
  const tokens = d.match(TOKEN) ?? []
  const subs: FlameSubPath[] = []
  let i = 0
  let cmd = ''
  let x = 0
  let y = 0
  let cur: Array<[number, number]> | null = null
  const num = (): number => Number(tokens[i++])

  while (i < tokens.length) {
    const tok = tokens[i] as string
    if (CMD.test(tok)) {
      cmd = tok
      i++
      if (tok === 'Z') {
        if (cur) subs.push({ pts: cur, area: bboxArea(cur) })
        cur = null
        continue
      }
    }
    if (cmd === 'M') {
      x = num()
      y = num()
      cur = [[x, y]]
      cmd = 'L'
    } else if (cmd === 'L') {
      x = num()
      y = num()
      cur?.push([x, y])
    } else if (cmd === 'C') {
      const x1 = num()
      const y1 = num()
      const x2 = num()
      const y2 = num()
      const x3 = num()
      const y3 = num()
      if (cur) sampleCubic(x, y, x1, y1, x2, y2, x3, y3, cur)
      x = x3
      y = y3
    } else {
      i++
    }
  }
  /** 没写 Z 的兜底 */
  if (cur) subs.push({ pts: cur, area: bboxArea(cur) })
  return subs
}

function bboxArea(pts: Array<[number, number]>): number {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [px, py] of pts) {
    if (px < minX) minX = px
    if (px > maxX) maxX = px
    if (py < minY) minY = py
    if (py > maxY) maxY = py
  }
  return Math.max(0, maxX - minX) * Math.max(0, maxY - minY)
}

const OUTER = parsePath(OUTER_D)
const INNER = parsePath(INNER_D)
const HIGHLIGHT = parsePath(HIGHLIGHT_D)

/** 火焰根部（缩放/旋转的支点），24×24 坐标 */
const BASE_X = 12.4
const BASE_Y = 23.5

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
const smoothstep = (a: number, b: number, v: number): number => {
  const u = clamp01((v - a) / (b - a))
  return u * u * (3 - 2 * u)
}
/** 带回弹的 ease-out（0→1，途中过冲一点） */
const backOut = (p: number): number => {
  const c = 1.70158
  const q = p - 1
  return 1 + (c + 1) * q * q * q + c * q * q
}

/** 摆动场：离火根越远摆得越开；两层用不同频率/相位 ⇒ 一小一大错开着晃 */
function wobble(x: number, y: number, t: number, amp: number, freq: number, phase: number): [number, number] {
  /** r³：只有上半段（火苗尖）明显摆，下半段贴着根 —— 否则整团火会像橡皮泥 */
  const r = clamp01((BASE_Y - y) / (BASE_Y - 1.5))
  const shaped = r * r * r
  const wave = Math.sin(2 * Math.PI * (freq * t - y * 0.06) + phase) + 0.22 * Math.sin(2 * Math.PI * (freq * 1.9 * t + x * 0.4) + phase * 1.7)
  const dx = shaped * amp * wave
  const dy = shaped * 0.3 * amp * Math.cos(2 * Math.PI * (freq * 0.8 * t + x * 0.3) + phase)
  return [dx, dy]
}

function scaleAboutBase(x: number, y: number, s: number, rot: number): [number, number] {
  const dx = x - BASE_X
  const dy = y - BASE_Y
  const c = Math.cos(rot)
  const sn = Math.sin(rot)
  return [BASE_X + (dx * c - dy * sn) * s, BASE_Y + (dx * sn + dy * c) * s]
}

interface LayerOpts {
  /** 整体缩放（入场） */
  scale: number
  rot: number
  /** 摆动幅度（24 坐标单位） */
  amp: number
  freq: number
  phase: number
  alpha: number
  fill: string | WechatMiniprogram.CanvasRenderingContext.CanvasGradient
  /** 小火星子路径不跟着主体大幅扭 */
  smallAmp: number
}

function drawLayer(ctx: Ctx, subs: FlameSubPath[], t: number, k: number, ox: number, oy: number, opts: LayerOpts): void {
  const maxArea = Math.max(...subs.map((s) => s.area), 1)
  ctx.save()
  ctx.globalAlpha = opts.alpha
  ctx.beginPath()
  for (const sub of subs) {
    const small = sub.area < maxArea * 0.08
    const amp = small ? opts.smallAmp : opts.amp
    const pts = sub.pts.map(([x, y]) => {
      const [wx, wy] = wobble(x, y, t, amp, opts.freq, opts.phase)
      const [tx, ty] = scaleAboutBase(x + wx, y + wy, opts.scale, opts.rot)
      return [ox + tx * k, oy + ty * k] as [number, number]
    })
    const [sx, sy] = pts[0] as [number, number]
    ctx.moveTo(sx, sy)
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i] as [number, number]
      ctx.lineTo(px, py)
    }
    ctx.closePath()
  }
  ctx.fillStyle = opts.fill
  ctx.fill()
  ctx.restore()
}

/** 入场缩放：内芯先亮（0→320ms），外层 300ms 再爆开（→1060ms） */
export function entranceScales(t: number): { inner: number; outer: number } {
  const inner = t <= 0 ? 0 : 0.15 + 0.85 * backOut(clamp01(t / 0.32))
  let outer = 0
  if (t >= 0.3) {
    const p = clamp01((t - 0.3) / 0.42)
    outer = t < 0.72 ? 0.5 + 0.66 * backOut(p) : 1.16 - 0.16 * smoothstep(0.72, 1.06, t)
  }
  return { inner, outer }
}

/**
 * 画一帧。
 * @param w/h       画布 CSS 像素尺寸（组件已按 dpr 缩放 ctx）
 * @param t         从入场开始的秒数；`SETTLED_T` 用来画「静止态」（关闭动画里用）
 * @param flameBox  火焰本体的设计尺寸（CSS px）。画布可以比它大得多（比如 100vw 的光场），
 *                  火焰仍按这个尺寸画在**画布中心**，多出来的空间全给光晕/白闪。
 */
export function drawFlame(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  flameBox = Math.min(w, h),
): void {
  ctx.clearRect(0, 0, w, h)
  /** 0.84：给回弹/摆动留边（同 CSS 版：268 / 320） */
  const k = (Math.min(flameBox, w, h) / 24) * 0.84
  /** 烧在画布正中：火焰坐标以画布中心为基准 */
  const ox = w / 2 - 12 * k
  const oy = h / 2 - 12 * k
  /** 光场半径（光晕 / 白闪）：跟着画布走，而不是火焰本体 —— 大画布才有「光铺满顶部」的效果 */
  const field = Math.min(w, h) * 0.46
  const { inner: innerScale, outer: outerScale } = entranceScales(t)
  const glowPulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.55 * t)
  const settled = t >= SETTLED_T

  /** 光晕（叠加混合，透出主题底色） */
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const glow = ctx.createRadialGradient(ox + 12.4 * k, oy + 15.5 * k, 0, ox + 12.4 * k, oy + 15.5 * k, field)
  glow.addColorStop(0, `rgba(255,143,31,${(0.32 + 0.14 * glowPulse).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(255,90,0,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
  ctx.restore()

  /** 冲击波（外层爆开那一下，只画一次） */
  if (t >= 0.3 && t <= 0.98) {
    const p = clamp01((t - 0.3) / 0.64)
    const r = (2 + 12 * p) * k
    ctx.save()
    ctx.globalAlpha = 0.45 * (1 - p)
    ctx.strokeStyle = 'rgba(255,143,31,0.9)'
    ctx.lineWidth = Math.max(1, 0.16 * k)
    ctx.beginPath()
    ctx.arc(ox + 12.4 * k, oy + 15.5 * k, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  /** 外层大火焰 */
  if (outerScale > 0) {
    const g = ctx.createLinearGradient(0, oy + 2 * k, 0, oy + 23.5 * k)
    g.addColorStop(0, '#FFAD3D')
    g.addColorStop(0.55, '#FF8F1F')
    g.addColorStop(1, '#FF7A12')
    const flick = 1 + 0.03 * Math.sin(2 * Math.PI * 0.9 * t) + 0.018 * Math.sin(2 * Math.PI * 2.3 * t + 1)
    drawLayer(ctx, OUTER, t, k, ox, oy, {
      scale: outerScale * flick,
      rot: 0.02 * Math.sin(2 * Math.PI * 0.7 * t),
      amp: 0.45,
      freq: 1.15,
      phase: 0,
      alpha: settled ? 0.97 : smoothstep(0.3, 0.44, t),
      fill: g,
      smallAmp: 0.1,
    })
  }

  /** 内芯小火焰（一直在晃，和外层不同频） */
  if (innerScale > 0) {
    const gi = ctx.createLinearGradient(0, oy + 12 * k, 0, oy + 23.5 * k)
    gi.addColorStop(0, '#FFD06A')
    gi.addColorStop(1, '#FFB636')
    drawLayer(ctx, INNER, t, k, ox, oy, {
      scale: innerScale * (1 + 0.04 * Math.sin(2 * Math.PI * 1.3 * t + 2)),
      rot: 0.03 * Math.sin(2 * Math.PI * 1.1 * t + 0.7),
      amp: 0.3,
      freq: 1.75,
      phase: 1.2,
      alpha: 0.98,
      fill: gi,
      smallAmp: 0.16,
    })
  }

  /** 高光 */
  if (innerScale > 0.6) {
    drawLayer(ctx, HIGHLIGHT, t, k, ox, oy, {
      scale: innerScale,
      rot: 0,
      amp: 0.16,
      freq: 1.9,
      phase: 2.1,
      alpha: 0.55,
      fill: '#FFD469',
      smallAmp: 0.05,
    })
  }

  /** 火星（叠加混合）：连续循环，不需要粒子池 */
  if (t >= 0.36) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 18; i++) {
      const life = 1.5 + (i % 5) * 0.18
      const p = ((t - 0.36) / life + i * 0.137) % 1
      const y = 22 - 17 * p
      const x = 7.5 + (i * 0.61) % 9 + Math.sin(2 * Math.PI * (p * 1.6 + i * 0.7)) * 0.7
      const alpha = clamp01(p * 5) * (1 - p) * 0.8
      const size = (0.16 + (i % 4) * 0.035) * (1 - p * 0.5) * k
      ctx.globalAlpha = alpha
      ctx.fillStyle = i % 3 === 0 ? '#FFE8C2' : '#FFD08A'
      ctx.beginPath()
      ctx.arc(ox + x * k, oy + y * k, size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 白闪（外层爆开时，中心透明的暖白光晕） */
  if (t >= 0.3 && t <= 0.62) {
    const p = clamp01((t - 0.3) / 0.32)
    const a = (1 - p) * 0.45
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const flash = ctx.createRadialGradient(ox + 12.4 * k, oy + 14 * k, 0, ox + 12.4 * k, oy + 14 * k, field)
    flash.addColorStop(0, 'rgba(255,255,255,0)')
    flash.addColorStop(0.38, `rgba(255,228,170,${(a * 0.9).toFixed(3)})`)
    flash.addColorStop(1, 'rgba(255,150,40,0)')
    ctx.fillStyle = flash
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  }
}

/** 关闭动画期间用的/首屏隐藏时的「已点亮」帧 */
export const SETTLED_T = 1.4
