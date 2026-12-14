/**
 * ⭐ 全屏串行提示（受控）：1-N 步，每一步 = 一个 canvas 场景 + 主题。
 *
 * 一步的形状与默认值见 `flow-modal-steps.ts`（唯一一处定义，别在这里再抄一份）：
 *   `{ key, title, content, theme: { bg, fg, image }, confirm: { text }, scene }`
 *
 * ⭐ **图区按 scene 分流**：`trophy` / `cookie` 走 `<scene3d-stage>`（WebGL 3D），其它 scene 走
 *    `<canvas-stage scene="{{current.scene}}" run="{{show}}" />`（2D）。绘制 / 音效 / 时长仍归
 *    对应场景代码（`canvas-stage/scenes.ts` 是时长 / 音效的唯一来源），本组件只管主题、文案、
 *    步骤条、确认按钮与收口事件。
 *
 * 交互：
 *   · 每一步有自己的配色 / 背景图；**s1 → s2 是过渡**（底色、字色 420ms，背景图交叉淡入淡出）
 *   · 确认按钮固定等**场景时长**（`durationMs`）才淡入（从 showStep 的步骤起点计时；不随舞台 init 漂移）
 *   · 最后一步点确认也要先退场 240ms 再 emit('done')；被中断 emit('interrupt')
 *   · 每一步点确认都 emit('confirm', { key, index, last })
 *
 * ⚠️ 组件**必须常驻**（页面不要 `wx:if`）：它是靠 `show` 做即时出现 / 280ms 收起的，
 *    摘掉节点就没有收起动画，也拿不到 interrupt。
 * ⚠️ 不用 `virtualHost`：根节点就是 fixed，没有排版需要；默认宿主最稳。
 */
import { getNavMetrics } from '../../lib/nav'
import { SCENE_EXIT_MS } from '../canvas-stage/scenes'
import {
  MIN_CONFIRM_DELAY_MS,
  THEME_MS,
  flowStepWarnings,
  normalizeFlowStep,
  planBgLayers,
  pruneBgLayers,
  emptyFlowStepView,
  type FlowBgLayer,
  type FlowStep,
} from './flow-modal-steps'

/** 组件实例上的**私有字段**（不参与渲染）—— 为什么不用 this.xxx 见 nav-bar.ts / ui-dialog.ts 同一段说明 */
interface Internals {
  /** 背景图层 key 的自增序号 */
  bgSeq: number
  confirmTimer: ReturnType<typeof setTimeout> | null
  pruneTimer: ReturnType<typeof setTimeout> | null
  /** 切步退场定时器（退场动画结束才换下一步） */
  exitTimer: ReturnType<typeof setTimeout> | null
  /** 步骤代次：切步后，上一步还没跑完的 setData 回调 / 定时器都作废 */
  stepSeq: number
  /** steps 的必填项告警只在每次打开时报一次，别在每帧 setData 里刷屏 */
  warned: boolean
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.bgSeq === undefined) p.bgSeq = 0
  if (p.confirmTimer === undefined) p.confirmTimer = null
  if (p.pruneTimer === undefined) p.pruneTimer = null
  if (p.exitTimer === undefined) p.exitTimer = null
  if (p.stepSeq === undefined) p.stepSeq = 0
  if (p.warned === undefined) p.warned = false
  return p
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    steps: { type: Array, value: [] as FlowStep[] },
  },

  data: {
    index: 0,
    total: 0,
    current: emptyFlowStepView(),
    /** 左上步骤条与胶囊按钮的同一水平线（px，来自系统实时胶囊位置） */
    headerTop: 0,
    headerH: 32,
    /** 步骤起点（ms）：传给舞台做动画时钟，让开场动画在 showStep 当下就起算，不等 280ms 入场 */
    stepStartedAt: 0,
    /** 场景时长跑完才为 true ⇒ 确认按钮淡入（见 WXML 的 opacity 条件类） */
    showConfirm: false,
    /** 切步退场中：canvas 先把当前场景淡出/缩小，到点才换 scene */
    exiting: false,
    /** 主题背景图：最多两层（旧层淡出 + 新层淡入），过渡结束摘掉旧的 */
    bgLayers: [] as FlowBgLayer[],
  },

  observers: {
    'show, steps': function (show: boolean, steps: FlowStep[]) {
      if (!show) {
        this.clearTimers()
        if (this.data.exiting) this.setData({ exiting: false })
        /** 关掉后，上一步没跑完的回调 / 定时器全部作废 */
        priv(this).stepSeq++
        priv(this).warned = false
        return
      }
      const list = Array.isArray(steps) ? steps : []
      if (!priv(this).warned) {
        priv(this).warned = true
        const warnings = flowStepWarnings(list)
        if (warnings.length) console.warn('[flow-modal] ' + warnings.join('；'))
      }
      this.showStep(0, list)
      /** ⚠️ attached 时可能还拿不到胶囊位置；真正展示时再量一次 */
      this.syncHeaderTop()
    },
  },

  lifetimes: {
    attached() {
      this.syncHeaderTop()
    },
    detached() {
      this.clearTimers()
      priv(this).stepSeq++
      if (this.data.show) this.triggerEvent('interrupt')
    },
  },

  pageLifetimes: {
    /** 页面被中断（切后台 / 跳走）：让父级把流程收口，避免 Promise 永远挂着 */
    hide() {
      if (this.data.show) this.triggerEvent('interrupt')
    },
  },

  methods: {
    /**
     * 切到某一步：
     *   ① 收起按钮，记下步骤起点 stepStartedAt；背景图按 planBgLayers 加一层 / 淡出旧层（420ms）
     *   ② 按钮从步骤起点固定等场景时长（durationMs）后出现，不随舞台初始化时刻漂移；
     *      舞台用同一个 stepStartedAt 做动画时钟 ⇒ 文字 / 背景 / 图标 / 按钮同一条时间线
     *   ③ 等 THEME_MS 后摘掉淡出的背景层
     * ⚠️ canvas 的「从头播」由 canvas-stage 的 scene 观察者负责，这里只切 current.scene。
     */
    showStep(index: number, steps: FlowStep[]): void {
      const list = Array.isArray(steps) ? steps : []
      const view = normalizeFlowStep(list[index], index)
      const p = priv(this)
      this.clearTimers()
      const seq = ++p.stepSeq
      const startedAt = Date.now()
      const plan = planBgLayers(this.data.bgLayers, view.theme.image, 'bg' + ++p.bgSeq)
      this.setData(
        {
          index,
          total: list.length,
          current: view,
          stepStartedAt: startedAt,
          showConfirm: false,
          bgLayers: plan.layers,
        },
        () => {
          if (seq !== p.stepSeq) return
          if (plan.added) {
            this.setData({
              bgLayers: this.data.bgLayers.map((l) =>
                l.key === plan.added ? { ...l, on: true } : l,
              ),
            })
          }
          /**
           * ⭐ 按钮时间固定 = 步骤起点 + max(durationMs, 200ms)；不从 started / 初始化时刻重排。
           *    扣掉 setData 回调已经走过的毫秒，保证各步的步点一致。
           */
          const delay = Math.max(0, Math.max(MIN_CONFIRM_DELAY_MS, view.durationMs) - (Date.now() - startedAt))
          p.confirmTimer = setTimeout(() => {
            p.confirmTimer = null
            if (seq !== p.stepSeq) return
            this.setData({ showConfirm: true })
          }, delay)
          p.pruneTimer = setTimeout(() => {
            p.pruneTimer = null
            if (seq !== p.stepSeq) return
            this.setData({ bgLayers: pruneBgLayers(this.data.bgLayers) })
          }, THEME_MS)
        },
      )
    },

    clearTimers(): void {
      const p = priv(this)
      if (p.confirmTimer) {
        clearTimeout(p.confirmTimer)
        p.confirmTimer = null
      }
      if (p.pruneTimer) {
        clearTimeout(p.pruneTimer)
        p.pruneTimer = null
      }
      if (p.exitTimer) {
        clearTimeout(p.exitTimer)
        p.exitTimer = null
      }
    },

    /** 左上步骤条对齐胶囊：展示时实时量一次；拿不到就落在状态栏下方 */
    syncHeaderTop(): void {
      const m = getNavMetrics()
      let top = 0
      let height = 0
      try {
        const rect = wx.getMenuButtonBoundingClientRect?.()
        if (rect && rect.top >= m.statusBarHeight && rect.height > 0) {
          top = rect.top
          height = rect.height
        }
      } catch {
        /* 取不到走兜底 */
      }
      if (!top || !height) {
        /** 兜底不能落到状态栏里：状态栏下 44px，至少避开时间/胶囊 */
        top = m.statusBarHeight + 44
        height = 32
      }
      if (top !== this.data.headerTop || height !== this.data.headerH) {
        this.setData({ headerTop: top, headerH: height })
      }
    },

    onConfirm(): void {
      /** 按钮淡入前（pointer-events-none）也不吃点击 —— 双保险；退场中也不吃 */
      if (!this.data.showConfirm || this.data.exiting) return
      const steps = (this.data.steps ?? []) as FlowStep[]
      const index = Number(this.data.index) || 0
      const last = index + 1 >= steps.length
      this.triggerEvent('confirm', {
        key: this.data.current.key,
        index,
        last,
      })
      /**
       * ⭐ 切步 / 收口 = 同一个 canvas 上两段动画：
       *   ① 先让当前场景离场（SCENE_EXIT_MS；3D 用 camera.zoom 缩到中心，flame 同时变暗熄灭）；
       *   ② 非最后一步：退场结束再换成下一步（新场景从同一步骤时钟进场，背景 420ms 过渡独立走）；
       *      最后一步：退场结束才 emit done，让排名 / 连战图标也有「缩小消失」的收尾。
       */
      const p = priv(this)
      this.setData({ showConfirm: false, exiting: true })
      p.exitTimer = setTimeout(() => {
        p.exitTimer = null
        if (!this.data.show) return
        if (last) {
          /** 保持 exiting=true，等父级 show=false 把整层收走；别在退场终点把图标弹回来 */
          this.triggerEvent('done')
          return
        }
        this.setData({ exiting: false })
        this.showStep(index + 1, steps)
      }, SCENE_EXIT_MS)
    },
    noop() {},
  },
})
