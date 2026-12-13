/**
 * ⭐ 饼干到账（Canvas 场景）：弹出回弹 + 冲击波 + 碎屑 + 金光 + 白闪。
 *
 * 为什么不用 cookie.svg：统一成 canvas 后图区不再支持图片，且 SVG 作为 canvas 图像源
 * 在小程序里并不可靠；这里用「不规则圆 + 巧克力豆」程序化画，观感与原图一致。
 *
 * 时序（与 CSS 版对齐）：
 *   0–720ms   弹出（22% → 过冲 → 回弹），720ms 后轻微浮动
 *   90–730ms  金色冲击波
 *   210–510ms 白闪
 *   240–960ms 碎屑向外炸开
 *   780ms     按钮可点了（场景 durationMs）
 */
import { backOut, clamp01 } from './math'

type Ctx = WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D

/** 饼干在 24 单位坐标系里的半径 */
const R = 9
/** 巧克力豆：相对饼干圆心的位置与半径 */
const CHIPS: Array<[number, number, number]> = [
  [-3.2, -2.6, 0.95],
  [0.7, -4.1, 0.8],
  [4.2, -0.7, 1.1],
  [-0.9, 0.7, 1.0],
  [3.1, 2.8, 0.9],
  [-4.1, 2.2, 0.82],
  [0.8, 4.2, 0.72],
]

/** 一圈不规则边缘（有点手作饼干的凹凸） */
function cookiePath(ctx: Ctx, cx: number, cy: number, r: number): void {
  const steps = 56
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2
    const wob = 1 + 0.03 * Math.sin(3 * a + 1.2) + 0.018 * Math.sin(5 * a - 0.7)
    const x = cx + Math.cos(a) * r * wob
    const y = cy + Math.sin(a) * r * wob
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

export function drawCookie(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  bodyBox = Math.min(w, h),
  /** 1 = 正常；退场时由舞台逐帧降下来（场景自己不再 clear，舞台负责清屏） */
  fade = 1,
): void {
  ctx.globalAlpha = fade
  const k = (Math.min(bodyBox, w, h) / 24) * 0.84
  const cx = w / 2
  const cy = h / 2
  /** 光场半径跟着画布走（100vw 光场时铺满顶部） */
  const field = Math.min(w, h) * 0.46

  const popP = clamp01(t / 0.72)
  const scale = 0.22 + 0.78 * backOut(popP)
  const rot = -0.5 * (1 - popP)
  const bobAge = t - 0.74
  const bob = bobAge > 0 ? 1 + 0.012 * Math.sin(2 * Math.PI * 0.8 * bobAge) : 1
  const bobRot = bobAge > 0 ? 0.02 * Math.sin(2 * Math.PI * 0.6 * bobAge) : 0

  /** 金色光晕 */
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const glowPulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.55 * t)
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, field)
  glow.addColorStop(0, `rgba(255,196,92,${(0.3 + 0.14 * glowPulse).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(255,170,40,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
  ctx.restore()

  /** 冲击波（90ms 起） */
  if (t >= 0.09 && t <= 0.73) {
    const p = clamp01((t - 0.09) / 0.64)
    ctx.save()
    ctx.globalAlpha = fade * 0.45 * (1 - p)
    ctx.strokeStyle = 'rgba(242,182,94,0.9)'
    ctx.lineWidth = Math.max(1, 0.16 * k)
    ctx.beginPath()
    ctx.arc(cx, cy, (R * 0.55 + 5.5 * p) * k, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  /** 碎屑（240ms 起，从饼干边缘炸出去） */
  if (t >= 0.24 && t <= 0.98) {
    const p = clamp01((t - 0.24) / 0.72)
    ctx.save()
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35
      const dist = (R + 0.4 + 3.8 * p) * k
      const size = (0.34 + (i % 3) * 0.12) * (1 - p * 0.4) * k
      const alpha = clamp01(p * 6) * (1 - p) * 0.9
      ctx.globalAlpha = fade * alpha
      ctx.fillStyle = i % 2 === 0 ? '#C98B4B' : '#8C5A25'
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist + 1.6 * p * p * k, size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 饼干本体 + 巧克力豆 */
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot + bobRot)
  ctx.scale(scale * bob, scale * bob)
  const r = R * k
  const body = ctx.createRadialGradient(-r * 0.28, -r * 0.32, r * 0.1, 0, 0, r * 1.15)
  body.addColorStop(0, '#E5B97B')
  body.addColorStop(0.7, '#D19B61')
  body.addColorStop(1, '#B87A38')
  ctx.beginPath()
  cookiePath(ctx, 0, 0, r)
  ctx.fillStyle = body
  ctx.fill()
  ctx.strokeStyle = 'rgba(120,75,35,0.28)'
  ctx.lineWidth = Math.max(1, 0.12 * k)
  ctx.stroke()
  for (const [dx, dy, cr] of CHIPS) {
    ctx.beginPath()
    ctx.arc(dx * k, dy * k, cr * k, 0, Math.PI * 2)
    ctx.fillStyle = '#5B3A24'
    ctx.fill()
  }
  ctx.restore()

  /** 白闪（210ms 起，中心透明的暖金光晕） */
  if (t >= 0.21 && t <= 0.55) {
    const p = clamp01((t - 0.21) / 0.32)
    const a = (1 - p) * 0.45
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, field)
    flash.addColorStop(0, 'rgba(255,255,255,0)')
    flash.addColorStop(0.36, `rgba(255,238,190,${(a * 0.95).toFixed(3)})`)
    flash.addColorStop(1, 'rgba(255,190,90,0)')
    ctx.fillStyle = flash
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  }
}
