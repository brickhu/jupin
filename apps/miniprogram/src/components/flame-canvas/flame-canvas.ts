/**
 * ⭐ **Canvas 版连战火焰**（实验，只在 ui-kit 里做 A/B；业务页暂不接）。
 *
 * 为什么用 Canvas：火焰的「扭动」是**逐点重采样**出来的（见 flame-canvas-draw.ts），
 * CSS 分层图只能整层 scale/rotate，做不到液体一样的形变；火光 / 火星 / 冲击波 / 白闪也能
 * 逐帧调透明度和混合模式。代价是要自己管 canvas 尺寸、dpr、rAF 的启停。
 *
 * ⚠️ 只在小程序 Canvas 2D（type="2d"）下工作：基础库 ≥ 2.9.0 才支持同层渲染，
 *    本项目 libVersion 3.18.2。**真机必须复测**两件事：
 *      ① 它能不能跟着 flow-modal 的 translate 一起滑入/滑出（原生组件的层级/同层老问题）；
 *      ② 320rpx 画布在 3x 屏上的清晰度（这里按 dpr 放大，上限 3）。
 * ⚠️ `run` 的语义与 flame-ignite 一致：false 时停 rAF，只画一帧「已点亮」的静态图，
 *    避免它在弹层关闭后还在后台烧 CPU。
 */
import { SETTLED_T, drawFlame } from './flame-canvas-draw'

interface Internals {
  canvas: WechatMiniprogram.Canvas | null
  ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D | null
  /** CSS 像素尺寸（画布的真实像素 = 它 × dpr） */
  w: number
  h: number
  running: boolean
  /** 入场起点的毫秒时间戳（日期时间，不用 rAF 的时间参数 —— 各端传参不一致） */
  startAt: number
  raf: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.canvas === undefined) p.canvas = null
  if (p.ctx === undefined) p.ctx = null
  if (p.w === undefined) p.w = 0
  if (p.h === undefined) p.h = 0
  if (p.running === undefined) p.running = false
  if (p.startAt === undefined) p.startAt = 0
  if (p.raf === undefined) p.raf = 0
  return p
}

Component({
  options: { virtualHost: true },

  properties: {
    /** 父级：这次流程是否在展示 —— 每次 false→true 都从头播 */
    run: { type: Boolean, value: false },
  },

  observers: {
    run(v: boolean) {
      if (v) this.start()
      else this.stop()
    },
  },

  lifetimes: {
    ready() {
      this.init()
    },
    detached() {
      this.stop()
    },
  },

  methods: {
    init(): void {
      const p = priv(this)
      this.createSelectorQuery()
        .select('#flame-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const info = (res?.[0] ?? null) as
            | { node?: WechatMiniprogram.Canvas; width?: number; height?: number }
            | null
          if (!info?.node || !info.width || !info.height) {
            console.warn('[flame-canvas] 拿不到 canvas 节点（类型必须写 type="2d"）')
            return
          }
          const canvas = info.node
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            console.warn('[flame-canvas] 拿不到 2d 上下文')
            return
          }
          const dpr = Math.min(3, Number(wx.getWindowInfo?.().pixelRatio) || 2)
          p.canvas = canvas
          p.ctx = ctx
          p.w = info.width
          p.h = info.height
          canvas.width = Math.round(info.width * dpr)
          canvas.height = Math.round(info.height * dpr)
          ctx.scale(dpr, dpr)
          if (this.data.run) this.start()
          else this.drawSettled()
        })
    },

    start(): void {
      const p = priv(this)
      if (!p.canvas || !p.ctx) return
      if (p.running) return
      p.running = true
      p.startAt = Date.now()
      const frame = (): void => {
        if (!p.running || !p.canvas || !p.ctx) return
        const t = (Date.now() - p.startAt) / 1000
        drawFlame(p.ctx, p.w, p.h, t)
        p.raf = p.canvas.requestAnimationFrame(frame)
      }
      p.raf = p.canvas.requestAnimationFrame(frame)
    },

    stop(): void {
      const p = priv(this)
      p.running = false
      if (p.raf && p.canvas) p.canvas.cancelAnimationFrame(p.raf)
      p.raf = 0
      this.drawSettled()
    },

    /** 关闭 / 隐藏时保留一团「已经点亮」的火，而不是黑掉 */
    drawSettled(): void {
      const p = priv(this)
      if (p.ctx) drawFlame(p.ctx, p.w, p.h, SETTLED_T)
    },
  },
})
