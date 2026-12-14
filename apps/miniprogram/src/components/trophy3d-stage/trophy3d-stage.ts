/**
 * ⭐ 排名提示 · WebGL 3D 奖杯舞台（flow-modal 的 trophy step 专用）。
 *
 * 与 canvas-stage 同一套时钟契约：`run` false→true 从头播；`run` false 画落定帧（不跑 rAF）。
 * 画什么在 `trophy3d-model.ts`；这里只负责找 canvas、建 WebGL 上下文、起停 rAF、
 * 过场淡出（CSS）与 0ms 的奖杯音效。
 *
 * ⚠️ 必须用 `type="webgl"` 的 canvas，节点要走 `fields({ node:true, size:true })` 查；
 *    不要把 WebGL 上下文建在 2D canvas 上（getContext('2d') 与 webgl 不能互换）。
 * ⚠️ 组件节点**不能加 virtualHost**：canvas 的 id 查询依赖真实节点。
 * ⚠️ 3D 参数只从 `trophy3d-model.ts` 来，别在这里再写一份尺寸 / 时长。
 */
import { canvasSceneOf } from '../canvas-stage/scenes'
import { playSound } from '../../lib/audio/play'
import { createTrophy3DScene, type Trophy3DScene } from './trophy3d-model'

let uidSeq = 0

interface Internals {
  canvas: any
  view: Trophy3DScene | null
  running: boolean
  /** 入场起点的毫秒时间戳 */
  startAt: number
  raf: number
  /** 查询节点重试次数 */
  tries: number
  /** 已经响过 0ms 音效（每次从头播重置） */
  played: boolean
  /** 最近一次 rAF 真的跑到的时刻（首帧看门狗用） */
  lastFrameAt: number
  /** 每次 start 的代次 */
  startSeq: number
  frameWatchdog: ReturnType<typeof setTimeout> | null
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.canvas === undefined) p.canvas = null
  if (p.view === undefined) p.view = null
  if (p.running === undefined) p.running = false
  if (p.startAt === undefined) p.startAt = 0
  if (p.raf === undefined) p.raf = 0
  if (p.tries === undefined) p.tries = 0
  if (p.played === undefined) p.played = false
  if (p.lastFrameAt === undefined) p.lastFrameAt = 0
  if (p.startSeq === undefined) p.startSeq = 0
  if (p.frameWatchdog === undefined) p.frameWatchdog = null
  return p
}

Component({
  properties: {
    /** 当前流程是否在展示 —— 每次 false→true 都从头播 */
    run: { type: Boolean, value: false },
    /** flow-modal 切步退场弹 true；用 CSS 做 240ms 透明度 + 缩放，与 2D 舞台同节奏 */
    exit: { type: Boolean, value: false },
    /** 只影响 dpr 上限：flow-modal 的大画布用 2，ui-kit 的静态小预览用 3 */
    bleed: { type: Boolean, value: true },
  },

  data: { uid: '', err: '' },

  observers: {
    run(v: boolean) {
      if (v) this.start()
      else this.stop()
    },
  },

  lifetimes: {
    attached() {
      this.setData({ uid: 'ts' + ++uidSeq })
    },
    ready() {
      /** 节点要等这一帧渲染完才查得到；失败会退避重试 */
      wx.nextTick(() => this.init())
    },
    detached() {
      this.stop()
      const p = priv(this)
      try {
        p.view?.dispose()
      } catch (e) {
        console.warn('[trophy3d-stage] release: ' + String(e))
      }
      p.view = null
      p.canvas = null
    },
  },

  methods: {
    init(): void {
      const uid = String(this.data.uid ?? '')
      if (!uid) {
        setTimeout(() => this.init(), 30)
        return
      }
      this.createSelectorQuery()
        .select('#ts-' + uid)
        .fields({ node: true, size: true })
        .exec((res) => {
          const info = (res?.[0] ?? null) as { node?: any; width?: number; height?: number } | null
          const p = priv(this)
          if (!info?.node || !info.width || !info.height) {
            if (p.tries < 4) {
              p.tries++
              setTimeout(() => this.init(), 120 * p.tries)
              return
            }
            this.setData({ err: 'WebGL 画布节点获取失败' })
            console.warn('[trophy3d-stage] 拿不到 canvas 节点', JSON.stringify(info ?? null))
            return
          }
          const canvas: any = info.node
          const width = Number(info.width)
          const height = Number(info.height)
          const cap = this.data.bleed ? 2 : 3
          const dpr = Math.min(cap, Number(wx.getWindowInfo?.().pixelRatio) || 2)
          try {
            /** 先按 CSS 尺寸写给 Three 读（它的 _width 从 canvas.width 来），随后 setPixelRatio 再乘 dpr */
            canvas.width = Math.round(width)
            canvas.height = Math.round(height)
            /** 实测开发者工具的 Canvas#getContext 不接受 webgl2，只接受 webgl；Three r162 支持 WebGL1 */
            const gl = canvas.getContext('webgl', {
              alpha: true, antialias: true, depth: true, stencil: false,
              premultipliedAlpha: true, preserveDrawingBuffer: true,
            })
            if (!gl) {
              this.setData({ err: 'WebGL 上下文获取失败' })
              console.warn('[trophy3d-stage] WebGL unavailable')
              return
            }
            /** three 的 WebGLRenderer 会在构造时挂 context lost 监听；小程序 canvas 节点没有这两个方法 */
            if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {}
            if (typeof canvas.removeEventListener !== 'function') canvas.removeEventListener = () => {}
            const view = createTrophy3DScene(canvas, gl, width, height, dpr)
            p.canvas = canvas
            p.view = view
            this.setData({ err: '' })
            if (this.data.run) this.start()
            else this.drawSettled()
          } catch (e) {
            this.setData({ err: 'WebGL 绘制初始化失败' })
            console.warn('[trophy3d-stage] 初始化异常：' + String(e))
          }
        })
    },

    /** 从 t=0 开始；`replayCues=false` 是首帧看门狗重拉时用 —— 音效别再响一遍 */
    start(replayCues = true): void {
      const p = priv(this)
      if (!p.canvas || !p.view || p.running) return
      p.running = true
      p.startAt = Date.now()
      p.lastFrameAt = 0
      const seq = ++p.startSeq
      if (p.frameWatchdog) {
        clearTimeout(p.frameWatchdog)
        p.frameWatchdog = null
      }
      if (replayCues) {
        const cues = canvasSceneOf('trophy')?.sounds ?? []
        for (const cue of cues) {
          if (cue.at <= 0) playSound(cue.src)
        }
        p.played = true
      }
      const frame = (): void => {
        if (!p.running || !p.canvas || !p.view) return
        p.lastFrameAt = Date.now()
        const t = (Date.now() - p.startAt) / 1000
        try {
          p.view.renderAt(t)
        } catch (e) {
          p.running = false
          this.setData({ err: 'WebGL 绘制异常' })
          console.warn('[trophy3d-stage] 绘制异常：' + String(e))
          return
        }
        p.raf = p.canvas.requestAnimationFrame(frame)
      }
      p.raf = p.canvas.requestAnimationFrame(frame)
      /** 与 canvas-stage 同一道首帧看门狗：个别基础库在弹层挂回后第一拍 rAF 不回调 */
      p.frameWatchdog = setTimeout(() => {
        p.frameWatchdog = null
        if (seq !== p.startSeq || !p.running || !this.data.run) return
        if (p.lastFrameAt > 0 && Date.now() - p.lastFrameAt < 300) return
        p.running = false
        if (p.raf && p.canvas) p.canvas.cancelAnimationFrame(p.raf)
        p.raf = 0
        this.start(false)
      }, 450)
    },

    stop(): void {
      const p = priv(this)
      p.running = false
      p.startSeq++
      if (p.frameWatchdog) {
        clearTimeout(p.frameWatchdog)
        p.frameWatchdog = null
      }
      if (p.raf && p.canvas) p.canvas.cancelAnimationFrame(p.raf)
      p.raf = 0
      this.drawSettled()
    },

    /** 非播放态保留一张落定帧：0.7s（缩放结束、星星已出现、轻微转角） */
    drawSettled(): void {
      const p = priv(this)
      if (!p.view) return
      try {
        p.view.renderAt((canvasSceneOf('trophy')?.settledMs ?? 700) / 1000)
      } catch (e) {
        console.warn('[trophy3d-stage] 静态帧绘制异常：' + String(e))
      }
    },
  },
})
