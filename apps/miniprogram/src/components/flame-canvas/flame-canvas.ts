/**
 * ⭐ **Canvas 版连战火焰**（实验，只在 ui-kit 里做 A/B；业务页暂不接）。
 *
 * 为什么用 Canvas：火焰的「扭动」是**逐点重采样**出来的（见 flame-canvas-draw.ts），
 * CSS 分层图只能整层 scale/rotate，做不到液体一样的形变；火光 / 火星 / 冲击波 / 白闪也能
 * 逐帧调透明度和混合模式。代价是要自己管 canvas 尺寸、dpr、rAF 的启停。
 *
 * ⚠️ 只在小程序 Canvas 2D（type="2d"）下工作：基础库 ≥ 2.9.0 才支持同层渲染，
 *    本项目 libVersion 3.18.2。真机要复测两件事：
 *      ① 能不能跟着 flow-modal 的 translate 滑入/滑出（原生组件的经典坑）；
 *      ② 320rpx 画布在 3x 屏上的清晰度（按 dpr 放大，上限 3）。
 * ⚠️ **不要加 virtualHost**：节点查询基于组件自己的节点树；虚拟节点下 createSelectorQuery
 *    可能拿不到 canvas（踩过：组件里加 virtualHost 后画布空白）。宁多一个宿主 view。
 * ⚠️ canvas 节点要**渲染完成后**才查得到：ready 里先 wx.nextTick，失败再退避重试几次，
 *    仍失败就画成一行错误文字（不要静默空白）。
 *
 * `run` 的语义与 flame-ignite 一致：false 时停 rAF，只画一帧「已点亮」的静态图，
 * 避免它在弹层关闭后还在后台烧 CPU。
 */
import { SETTLED_T, drawFlame } from './flame-canvas-draw'

/** 每个实例一个画布 id：同一页可能有多个 canvas（弹层里 + 静态预览），别让选择器串台 */
let uidSeq = 0

interface Internals {
  canvas: WechatMiniprogram.Canvas | null
  ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D | null
  /** CSS 像素尺寸（画布的真实像素 = 它 × dpr） */
  w: number
  h: number
  /** 火焰本体的设计尺寸（CSS px）——画布可能是 100vw 的光场，火焰仍按图区大小画 */
  flameBox: number
  running: boolean
  /** 入场起点的毫秒时间戳（不用 rAF 的时间参数 —— 各端传参不一致） */
  startAt: number
  raf: number
  /** 查询重试次数 */
  tries: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.canvas === undefined) p.canvas = null
  if (p.ctx === undefined) p.ctx = null
  if (p.w === undefined) p.w = 0
  if (p.h === undefined) p.h = 0
  if (p.flameBox === undefined) p.flameBox = 0
  if (p.running === undefined) p.running = false
  if (p.startAt === undefined) p.startAt = 0
  if (p.raf === undefined) p.raf = 0
  if (p.tries === undefined) p.tries = 0
  return p
}

Component({
  properties: {
    /** 父级：这次流程是否在展示 —— 每次 false→true 都从头播 */
    run: { type: Boolean, value: false },
    /**
     * true（默认）：画布是 100vw 见方的**光场**，火焰按 320rpx 画在正中 —— 光晕不会被图区边缘裁掉；
     * false：画布就是 320rpx 图区（ui-kit 的静态预览、需要小画布时用）。
     */
    bleed: { type: Boolean, value: true },
  },

  data: {
    /** 本实例的画布 id（attached 里分配；避免同页两个 canvas 抢同一个 id） */
    uid: '',
    /** 拿不到节点时显示在这里（空 = 正常） */
    err: '',
  },

  observers: {
    run(v: boolean) {
      if (v) this.start()
      else this.stop()
    },
  },

  lifetimes: {
    attached() {
      this.setData({ uid: 'fc' + ++uidSeq })
    },
    ready() {
      /** ⚠️ 等这一帧渲染完再查节点；查不到会退避重试 */
      wx.nextTick(() => this.init())
    },
    detached() {
      this.stop()
    },
  },

  methods: {
    init(): void {
      const uid = String(this.data.uid ?? '')
      if (!uid) {
        /** attached 的 setData 还没落下来（极少见）：下一拍再试 */
        setTimeout(() => this.init(), 30)
        return
      }
      this.createSelectorQuery()
        .select('#fc-box-' + uid)
        .boundingClientRect()
        .select('#fc-' + uid)
        .fields({ node: true, size: true })
        .exec((res) => {
          const box = (res?.[0] ?? null) as { width?: number; height?: number } | null
          const info = (res?.[1] ?? null) as
            | { node?: WechatMiniprogram.Canvas; width?: number; height?: number }
            | null
          const p = priv(this)
          if (!info?.node || !info.width || !info.height) {
            /** 节点还没渲染 / 尺寸是 0：退避重试（原生 canvas 首次渲染会慢半拍） */
            if (p.tries < 4) {
              p.tries++
              setTimeout(() => this.init(), 120 * p.tries)
              return
            }
            this.setData({ err: 'canvas 节点获取失败' })
            console.warn('[flame-canvas] 拿不到 canvas 节点', JSON.stringify(info ?? null))
            return
          }
          const canvas = info.node
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            this.setData({ err: 'canvas 2d 上下文获取失败' })
            return
          }
          /** 光场画布面积大（100vw），dpr 封顶 2 省内存/填充率；小画布仍用 3 */
          const cap = this.data.bleed ? 2 : 3
          const dpr = Math.min(cap, Number(wx.getWindowInfo?.().pixelRatio) || 2)
          p.canvas = canvas
          p.ctx = ctx
          p.w = info.width
          p.h = info.height
          /** 火焰本体按图区盒子（320rpx）画，不跟着 100vw 画布放大 */
          p.flameBox = Math.min(box?.width || info.width, box?.height || info.height)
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
        try {
          drawFlame(p.ctx, p.w, p.h, t, p.flameBox)
        } catch (e) {
          p.running = false
          this.setData({ err: 'canvas 绘制异常' })
          console.warn('[flame-canvas] 绘制异常：' + String(e))
          return
        }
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
      if (!p.ctx) return
      try {
        drawFlame(p.ctx, p.w, p.h, SETTLED_T, p.flameBox)
      } catch (e) {
        console.warn('[flame-canvas] 静态帧绘制异常：' + String(e))
      }
    },
  },
})
