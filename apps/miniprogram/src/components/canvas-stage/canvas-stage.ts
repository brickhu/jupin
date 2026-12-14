/**
 * ⭐ **Canvas 舞台** —— flow-modal 图区的唯一渲染组件（2D canvas）。
 *
 * 一个组件、一个场景名：
 *   · `scene`：`scenes.ts` 里的场景（绘制 + 音效 + 时长都在那段代码里）
 *   · `run`：弹层是否在展示；false 时停 rAF，只画一帧落定图（省电，不做后台动画）
 *   · `bleed`：只影响 **dpr 上限**（flow-modal 的 100vw 画布用 2，ui-kit 的 320rpx 预览用 3）；
 *     画布尺寸/位置完全由使用方给，组件只铺满父容器
 *   · `bodyRatio`：主体（火焰/饼干）占 `min(w,h)` 的比例，**默认 320/750 ≈ 0.427**；
 *     不写死 px，画布变大变小主体按比例跟着走（用户 2026-12-14 定）
 *
 * ⚠️ 只在小程序 Canvas 2D（type="2d"）下工作：基础库 ≥ 2.9.0 才支持同层渲染，
 *    本项目 libVersion 3.18.2。真机要复测两件事：
 *      ① 能不能跟着 flow-modal 的 translate 滑入/滑出（原生组件的经典坑）；
 *      ② 100vw 光场在大屏 2x/3x 下的清晰度与帧率（画布按 dpr 放大，光场封顶 2）。
 * ⚠️ **不要加 virtualHost**：节点查询基于组件自己的节点树；虚拟节点下 createSelectorQuery
 *    可能拿不到 canvas（踩过：组件里加 virtualHost 后画布空白）。宁多一个宿主 view。
 * ⚠️ canvas 节点要**渲染完成后**才查得到：ready 里先 wx.nextTick，失败再退避重试几次，
 *    仍失败就画成一行错误文字（不要静默空白）。
 */
import { SETTLED_T, clamp01 } from './math'
import { SCENE_EXIT_MS, canvasSceneOf, type CanvasScene } from './scenes'
import { playSound } from '../../lib/audio/play'

/** 每个实例一个画布 id：同一页可能有多个 canvas（弹层里 + 静态预览），别让选择器串台 */
let uidSeq = 0

interface Internals {
  canvas: WechatMiniprogram.Canvas | null
  ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D | null
  /** CSS 像素尺寸（画布的真实像素 = 它 × dpr） */
  w: number
  h: number
  /** 主体（火焰/饼干）的设计尺寸（CSS px）——画布可能是 100vw 光场，主体仍按图区大小画 */
  bodyBox: number
  running: boolean
  /** 入场起点的毫秒时间戳（不用 rAF 的时间参数 —— 各端传参不一致） */
  startAt: number
  raf: number
  /** 查询重试次数 */
  tries: number
  /** 当前场景（绘制 + 音效 + 时长） */
  scene: CanvasScene | null
  /** 已经响过的音效下标（每次从头播时重置） */
  played: boolean[]
  /** 退场起点（0 = 不在退场） */
  exitAt: number
  /** 最近一次 rAF 帧真的跑到的时刻（首帧看门狗用） */
  lastFrameAt: number
  /** 每次 start 的代次：旧看门狗回来时发现代次变了就什么都不做 */
  startSeq: number
  /** 首帧看门狗：rAF 一次都没来的时候重新拉起一帧 */
  frameWatchdog: ReturnType<typeof setTimeout> | null
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.canvas === undefined) p.canvas = null
  if (p.ctx === undefined) p.ctx = null
  if (p.w === undefined) p.w = 0
  if (p.h === undefined) p.h = 0
  if (p.bodyBox === undefined) p.bodyBox = 0
  if (p.running === undefined) p.running = false
  if (p.startAt === undefined) p.startAt = 0
  if (p.raf === undefined) p.raf = 0
  if (p.tries === undefined) p.tries = 0
  if (p.scene === undefined) p.scene = null
  if (p.played === undefined) p.played = []
  if (p.exitAt === undefined) p.exitAt = 0
  if (p.lastFrameAt === undefined) p.lastFrameAt = 0
  if (p.startSeq === undefined) p.startSeq = 0
  if (p.frameWatchdog === undefined) p.frameWatchdog = null
  return p
}

Component({
  properties: {
    /** 父级：这次流程是否在展示 —— 每次 false→true 都从头播 */
    run: { type: Boolean, value: false },
    /**
     * ⚠️ 现在只影响 dpr 上限：true（默认）封顶 2（flow-modal 的 100vw 画布），
     * false 用 3（ui-kit 的 320rpx 静态预览）。画布尺寸/位置由使用方给。
     */
    bleed: { type: Boolean, value: true },
    /**
     * ⭐ 主体（火焰 / 饼干）占 `min(w,h)` 的比例，**默认 320/750 ≈ 0.427**。
     * 不写死 px：画布变大变小，主体按比例跟着走（用户 2026-12-14 定）。
     * ui-kit 的 320rpx 预览传 1（让预览里的主体铺满）。
     */
    bodyRatio: { type: Number, value: 320 / 750 },
    /** 场景名（见 scenes.ts）；步骤的 `scene` 由 flow-modal 传进来 */
    scene: { type: String, value: '' },
    /**
     * 退场：flow-modal 在切步时先拉 true，当前场景淡出 / 缩小（同一个 canvas），
     * 到 SCENE_EXIT_MS 后再换 scene（新场景从 t=0 进场）。
     */
    exit: { type: Boolean, value: false },
    /** 步骤起点（ms）：flow-modal showStep 的时间；动画时钟从这里起算（初帧就带已经过去的初始化毫秒） */
    startAnchor: { type: Number, value: 0 },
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
    /** 切步 / 场景变化：同一块画布从头播新场景 */
    scene() {
      this.restart()
    },
    /** 退场：从这一帧开始把当前场景按 SCENE_EXIT_MS 淡出 / 缩小 */
    exit(v: boolean) {
      priv(this).exitAt = v ? Date.now() : 0
    },
  },

  lifetimes: {
    attached() {
      this.setData({ uid: 'cs' + ++uidSeq })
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
        .select('#cs-' + uid)
        .fields({ node: true, size: true })
        .exec((res) => {
          const info = (res?.[0] ?? null) as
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
            console.warn('[canvas-stage] 拿不到 canvas 节点', JSON.stringify(info ?? null))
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
          /** 主体按画布短边的固定比例画；不写死 px，画布变大变小按比例跟着走 */
          const ratio = Math.min(1, Math.max(0.1, Number(this.data.bodyRatio) || 320 / 750))
          p.bodyBox = Math.min(info.width, info.height) * ratio
          canvas.width = Math.round(info.width * dpr)
          canvas.height = Math.round(info.height * dpr)
          ctx.scale(dpr, dpr)
          this.applyScene()
          if (this.data.run && p.scene) this.start()
          else this.drawSettled()
        })
    },

    /** 把 `scene` 属性解析成场景；空名 = 流程还没开（先不报错） */
    applyScene(): boolean {
      const p = priv(this)
      const name = String(this.data.scene ?? '').trim()
      if (!name) {
        p.scene = null
        this.setData({ err: '' })
        return false
      }
      const scene = canvasSceneOf(name)
      if (!scene) {
        p.scene = null
        this.setData({ err: 'canvas 场景不存在' })
        console.warn('[canvas-stage] 未知场景：' + name)
        return false
      }
      p.scene = scene
      this.setData({ err: '' })
      return true
    },

    /** 切场景：停掉旧循环、重置音效，再从 t=0 播新场景 */
    restart(): void {
      const p = priv(this)
      p.running = false
      p.exitAt = 0
      if (p.raf && p.canvas) p.canvas.cancelAnimationFrame(p.raf)
      p.raf = 0
      this.applyScene()
      if (this.data.run && p.scene) this.start()
      else this.drawSettled()
    },

    /**
     * @param replayCues 重新播场景音效。首帧看门狗重拉 rAF 时传 false ——
     *   音效已经在第一次 start 时播过，不能再响一遍。
     */
    start(replayCues = true): void {
      const p = priv(this)
      if (!p.canvas || !p.ctx) return
      if (!p.scene && !this.applyScene()) return
      if (p.running) return
      p.running = true
      const anchor = Number(this.data.startAnchor)
      p.startAt = anchor > 0 ? anchor : Date.now()
      p.exitAt = 0
      p.lastFrameAt = 0
      const seq = ++p.startSeq
      if (p.frameWatchdog) {
        clearTimeout(p.frameWatchdog)
        p.frameWatchdog = null
      }
      if (replayCues) p.played = []
      /** ⭐ 音效和动画共用这个时钟：at<=0 的先响，其余在帧循环里跨过 at 时响 */
      const cues = p.scene?.sounds ?? []
      if (replayCues) {
        for (let i = 0; i < cues.length; i++) {
          const cue = cues[i] as { at: number; src: string }
          if (cue.at <= 0) {
            playSound(cue.src)
            p.played[i] = true
          }
        }
      }
      const frame = (): void => {
        if (!p.running || !p.canvas || !p.ctx) return
        p.lastFrameAt = Date.now()
        const t = (Date.now() - p.startAt) / 1000
        for (let i = 0; i < cues.length; i++) {
          const cue = cues[i] as { at: number; src: string }
          if (!p.played[i] && t * 1000 >= cue.at) {
            playSound(cue.src)
            p.played[i] = true
          }
        }
        /** ⭐ 退场：同一个 canvas 上先把旧场景淡出/缩小，flow-modal 到点后再换 scene */
        const ep = p.exitAt ? clamp01((Date.now() - p.exitAt) / SCENE_EXIT_MS) : 0
        try {
          p.ctx.clearRect(0, 0, p.w, p.h)
          p.ctx.save()
          if (ep > 0) {
            const s = 1 - 0.18 * ep
            p.ctx.translate(p.w / 2, p.h / 2 - p.w * 0.02 * ep)
            p.ctx.scale(s, s)
            p.ctx.translate(-p.w / 2, -p.h / 2)
          }
          p.scene?.draw(p.ctx, p.w, p.h, t, p.bodyBox, 1 - ep)
          p.ctx.restore()
        } catch (e) {
          p.running = false
          this.setData({ err: 'canvas 绘制异常' })
          console.warn('[canvas-stage] 绘制异常：' + String(e))
          return
        }
        p.raf = p.canvas.requestAnimationFrame(frame)
      }
      p.raf = p.canvas.requestAnimationFrame(frame)
      /**
       * ⚠️ 首帧看门狗：画布刚由 `wx:if` 挂回来 / 弹层刚显隐切换时，
       *    个别基础库会让第一次 requestAnimationFrame 一直不回调 —— 画面就停在了空白。
       *    450ms 内一帧都没来 ⇒ 不重播音效地再拉一次；正常动画的第一帧早就来了，不会触发。
       */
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

    /** 关闭 / 隐藏时保留落定画面，而不是黑掉 */
    drawSettled(): void {
      const p = priv(this)
      if (!p.ctx) return
      try {
        p.ctx.clearRect(0, 0, p.w, p.h)
        /** 场景可指定自己的落定帧时刻（如排名：2.3s 才成形）；默认沿用 SETTLED_T */
        const settled = (p.scene?.settledMs ?? SETTLED_T * 1000) / 1000
        p.scene?.draw(p.ctx, p.w, p.h, settled, p.bodyBox, 1)
      } catch (e) {
        console.warn('[canvas-stage] 静态帧绘制异常：' + String(e))
      }
    },
  },
})
