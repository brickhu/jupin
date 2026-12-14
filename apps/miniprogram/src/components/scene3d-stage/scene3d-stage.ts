/**
 * ⭐ flow-modal 的 WebGL 3D 舞台（`trophy` 奖杯 / `cookie` 饼干 / `flame` 连战火焰）。
 *
 * 与 canvas-stage 同一套时钟契约：`run` false→true 从头播；`run` false 画落定帧（不跑 rAF）。
 * 画什么在 `trophy3d-model.ts` / `cookie3d-model.ts` / `flame3d-model.ts`；这里只负责找 canvas、建 WebGL 上下文、
 * 起停 rAF、过场淡出（CSS）与按场景音效。切 scene 时丢掉旧视图（上下文不要丢，新的视图复用它）。
 *
 * ⚠️ 必须用 `type="webgl"` 的 canvas，节点要走 `fields({ node:true, size:true })` 查；
 *    不要把 WebGL 上下文建在 2D canvas 上（getContext('2d') 与 webgl 不能互换）。
 * ⚠️ 组件节点**不能加 virtualHost**：canvas 的 id 查询依赖真实节点。
 * ⚠️ 3D 参数只从 `pages/scene3d/` 的模型来，别在这里再写一份尺寸 / 时长。
 * ⚠️ 三个模型 + Three.js 在 `pages/scene3d` **分包**，只能 `require.async`；主包最多留 type import。
 */
import { canvasSceneOf, SCENE_EXIT_MS } from '../canvas-stage/scenes'
import { playSound } from '../../lib/audio/play'
import type { Trophy3DScene } from '../../pages/scene3d/trophy3d-model'
import type { Cookie3DScene } from '../../pages/scene3d/cookie3d-model'
import type { Flame3DScene } from '../../pages/scene3d/flame3d-model'
import { loadScene3DModels, type Scene3DModels } from './scene3d-loader'

let uidSeq = 0

type Scene3DView = Trophy3DScene | Cookie3DScene | Flame3DScene

interface Internals {
  canvas: any
  view: Scene3DView | null
  /** 分包模型加载完成后的工厂；未加载时 null */
  models: Scene3DModels | null
  /** detached 后置 false：晚到的 load / init 回调直接丢弃 */
  alive: boolean
  /** 每次 init/getCanvas 的请求代次，晚到的 load 结果作废 */
  loadSeq: number
  gl: any
  width: number
  height: number
  dpr: number
  running: boolean
  /** 入场起点的毫秒时间戳 */
  startAt: number
  raf: number
  /** 查询节点重试次数 */
  tries: number
  /** 每条音效是否已经响过（每次从头播重置） */
  played: boolean[]
  /** 最近一次 rAF 真的跑到的时刻（首帧看门狗用） */
  lastFrameAt: number
  /** 每次 start 的代次 */
  startSeq: number
  frameWatchdog: ReturnType<typeof setTimeout> | null
  /** 退场起点（0 = 不在退场）；用 WebGL 相机 zoom 缩到中心 */
  exitAt: number
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.canvas === undefined) p.canvas = null
  if (p.view === undefined) p.view = null
  if (p.models === undefined) p.models = null
  if (p.alive === undefined) p.alive = true
  if (p.loadSeq === undefined) p.loadSeq = 0
  if (p.gl === undefined) p.gl = null
  if (p.width === undefined) p.width = 0
  if (p.height === undefined) p.height = 0
  if (p.dpr === undefined) p.dpr = 0
  if (p.running === undefined) p.running = false
  if (p.startAt === undefined) p.startAt = 0
  if (p.raf === undefined) p.raf = 0
  if (p.tries === undefined) p.tries = 0
  if (p.played === undefined) p.played = []
  if (p.lastFrameAt === undefined) p.lastFrameAt = 0
  if (p.startSeq === undefined) p.startSeq = 0
  if (p.frameWatchdog === undefined) p.frameWatchdog = null
  if (p.exitAt === undefined) p.exitAt = 0
  return p
}

Component({
  properties: {
    /** 当前流程是否在展示 —— 每次 false→true 都从头播 */
    run: { type: Boolean, value: false },
    /** flow-modal 切步退场弹 true；240ms 内 WebGL 相机 zoom 1→0，把整幅画面缩到中心消失 */
    exit: { type: Boolean, value: false },
    /** 步骤起点（ms）：showStep 的 Date.now()。动画直接从这个时刻起算，不再等 280ms 入场 */
    startAnchor: { type: Number, value: 0 },
    /** 只影响 dpr 上限：flow-modal 的大画布用 2，ui-kit 的静态小预览用 3 */
    bleed: { type: Boolean, value: true },
    /** 要画的 3D 场景名（trophy / cookie / flame） */
    scene: { type: String, value: '' },
  },

  data: { uid: '', err: '' },

  observers: {
    run(v: boolean) {
      if (v) this.start()
      else this.stop()
    },
    /** cookie → trophy 的同一个舞台实例里换场景：旧视图丢掉，在同一 WebGL 上下文上重建 */
    scene() {
      this.rebuildScene()
    },
    /** 退场用真 WebGL 缩放（父级 CSS transform 对原生 WebGL canvas 不生效，之前用户看不到离场） */
    exit(v: boolean) {
      priv(this).exitAt = v ? Date.now() : 0
    },
  },

  lifetimes: {
    attached() {
      priv(this).alive = true
      this.setData({ uid: 's3' + ++uidSeq })
    },
    ready() {
      /** 节点要等这一帧渲染完才查得到；失败会退避重试 */
      wx.nextTick(() => this.init())
    },
    detached() {
      const p = priv(this)
      p.alive = false
      p.loadSeq++
      this.stop()
      try {
        p.view?.dispose()
      } catch (e) {
        console.warn('[scene3d-stage] release: ' + String(e))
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
        .select('#s3-' + uid)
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
            console.warn('[scene3d-stage] 拿不到 canvas 节点', JSON.stringify(info ?? null))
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
              console.warn('[scene3d-stage] WebGL unavailable')
              return
            }
            /** three 的 WebGLRenderer 会在构造时挂 context lost 监听；小程序 canvas 节点没有这两个方法 */
            if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {}
            if (typeof canvas.removeEventListener !== 'function') canvas.removeEventListener = () => {}
            p.canvas = canvas
            p.gl = gl
            p.width = width
            p.height = height
            p.dpr = dpr
            const request = ++p.loadSeq
            /** 模型 + Three.js 在 pages/scene3d 分包；require.async 第一次调用触发下载。成功后用当前 scene 建视图 */
            loadScene3DModels().then(
              (models) => {
                if (!p.alive || p.loadSeq !== request || p.canvas !== canvas) return
                p.models = models
                if (!this.applyView()) return
                if (this.data.run) this.start()
                else this.drawSettled()
              },
              (e: unknown) => {
                if (!p.alive || p.loadSeq !== request) return
                this.setData({ err: '3D 资源加载失败，请稍后重试' })
                console.warn('[scene3d-stage] 3D 分包加载失败：' + String(e))
              },
            )
          } catch (e) {
            this.setData({ err: 'WebGL 绘制初始化失败' })
            console.warn('[scene3d-stage] 初始化异常：' + String(e))
          }
        })
    },

    /** 按当前 scene 创建视图；初始化和切场景都走这里（同一 gl 上下文） */
    applyView(): boolean {
      const p = priv(this)
      const name = String(this.data.scene ?? '').trim()
      if (!p.canvas || !p.gl || !p.width || !p.height) return false
      const models = p.models
      if (!models) return false
      try {
        let view: Scene3DView
        if (name === 'cookie') view = models.createCookie3DScene(p.canvas, p.gl, p.width, p.height, p.dpr)
        else if (name === 'trophy') view = models.createTrophy3DScene(p.canvas, p.gl, p.width, p.height, p.dpr)
        else if (name === 'flame') view = models.createFlame3DScene(p.canvas, p.gl, p.width, p.height, p.dpr)
        else {
          p.view = null
          this.setData({ err: '3D 场景不存在：' + name })
          console.warn('[scene3d-stage] 未知场景：' + name)
          return false
        }
        p.view = view
        this.setData({ err: '' })
        return true
      } catch (e) {
        p.view = null
        this.setData({ err: 'WebGL 绘制初始化失败' })
        console.warn('[scene3d-stage] 初始化异常：' + String(e))
        return false
      }
    },

    /** 同一舞台实例切 3D 场景（cookie ↔ trophy）：停旧循环、丢掉旧视图，上下文留着给新视图 */
    rebuildScene(): void {
      const p = priv(this)
      if (!p.canvas || !p.gl) return
      this.stop()
      p.exitAt = 0
      /** init 的分包还在路上时，回来会按最新的 this.data.scene 建视图 */
      if (!p.models) return
      this.applyView()
      p.played = []
      if (this.data.run) this.start()
      else this.drawSettled()
    },

    /** 从步骤起点开始；`replayCues=false` 是首帧看门狗重拉时用 —— 音效别再响一遍 */
    start(replayCues = true): void {
      const p = priv(this)
      if (!p.canvas || !p.view || p.running) return
      p.running = true
      const anchor = Number(this.data.startAnchor)
      p.startAt = anchor > 0 ? anchor : Date.now()
      p.lastFrameAt = 0
      const seq = ++p.startSeq
      if (p.frameWatchdog) {
        clearTimeout(p.frameWatchdog)
        p.frameWatchdog = null
      }
      const cues = canvasSceneOf(this.data.scene)?.sounds ?? []
      if (replayCues) {
        p.played = []
        for (let i = 0; i < cues.length; i++) {
          const cue = cues[i] as { at: number; src: string }
          if (cue.at <= 0) {
            playSound(cue.src)
            p.played[i] = true
          }
        }
      }
      const frame = (): void => {
        if (!p.running || !p.canvas || !p.view) return
        p.lastFrameAt = Date.now()
        const t = (Date.now() - p.startAt) / 1000
        for (let i = 0; i < cues.length; i++) {
          const cue = cues[i] as { at: number; src: string }
          if (!p.played[i] && t * 1000 >= cue.at) {
            playSound(cue.src)
            p.played[i] = true
          }
        }
        const exitLinear = p.exitAt ? Math.min(1, Math.max(0, (Date.now() - p.exitAt) / SCENE_EXIT_MS)) : 0
        /** 平滑起步：1 → 0 的缩放，结束时图形自然缩成一个点消失 */
        const exit = exitLinear * exitLinear * (3 - 2 * exitLinear)
        try {
          p.view.renderAt(t, exit)
        } catch (e) {
          p.running = false
          this.setData({ err: 'WebGL 绘制异常' })
          console.warn('[scene3d-stage] 绘制异常：' + String(e))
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

    /** 非播放态保留落定帧：trophy=0.7s（星星已出现、轻微转角）；cookie / flame 默认用全局 SETTLED_T */
    drawSettled(): void {
      const p = priv(this)
      if (!p.view) return
      try {
        p.view.renderAt((canvasSceneOf(this.data.scene)?.settledMs ?? 1400) / 1000)
      } catch (e) {
        console.warn('[scene3d-stage] 静态帧绘制异常：' + String(e))
      }
    },
  },
})
