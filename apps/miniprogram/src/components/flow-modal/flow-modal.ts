/**
 * ⭐ 全屏串行提示（受控）：1-N 个步骤，每一步可带自己的 theme 与图区动画。
 *
 * steps 的完整形状与默认值见 `flow-modal-steps.ts`（唯一一处定义，别在这里再抄一份）：
 *   `{ key, title, content, theme: { bg, fg, image }, confirm: { text }, sound,
 *      animation, animationMs, picture }`
 *
 * ⭐⭐ **图区默认是插槽**：不传 `picture` 的步骤，组件画 `<slot name="picture">` ——
 *    页面可以放图片 / GIF / SVG，也可以放一段自己写的动画（连战那团火焰）。
 *    页面靠 `bind:change` 回传的 `key` 在槽里切换每一步的图（见 flow-modal-steps.ts 的说明）。
 *
 * 交互（用户 2026-12-13 定）：
 *   · 每一步有自己的配色 / 背景图；**s1 → s2 是过渡**（底色、字色 420ms，背景图交叉淡入淡出）
 *   · 图区按 `animation`（默认 `animate-flow-pop` 的 scale 放大）进场；
 *     **确认按钮等 `animationMs` 播完才淡入**，所以「图先出现、按钮后出现」
 *   · 最后一步点确认后 emit('done')；被中断（切后台 / 跳走 / 销毁）emit('interrupt')
 *   · 每一步点确认都 emit('confirm', { key, index, last }) ——
 *     `confirm.callback` 不能写成函数（过 WXML 数据层会被序列化掉），页面用它按 key 分发
 *   · 默认 slot 在内容下方（与 picture 槽是两回事）
 *
 * ⚠️ 组件**必须常驻**（页面不要 `wx:if`）：它是靠 `show` 做 280ms 出场/收起的，
 *    摘掉节点就没有收起动画，也拿不到 interrupt。
 * ⚠️ 不用 `virtualHost`：这个组件没有排版上的需要（根节点就是 fixed），
 *    没必要拿「虚拟节点 + 具名插槽」去赌基础库的兼容性 —— 默认宿主最稳。
 */
import { getNavMetrics } from '../../lib/nav'
import { playSound } from '../../lib/audio/play'
import {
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
  /** 卡点音效的定时器（切步 / 关闭时全部清掉，避免上一页的声音串到下一页） */
  cueTimers: Array<ReturnType<typeof setTimeout>>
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
  if (p.cueTimers === undefined) p.cueTimers = []
  if (p.stepSeq === undefined) p.stepSeq = 0
  if (p.warned === undefined) p.warned = false
  return p
}

Component({
  options: {
    /** ⚠️ 不声明它，模板里**只认第一个 `<slot>`** —— picture 槽位会静默不渲染 */
    multipleSlots: true,
  },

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
    /** 每次 step 切换时先 false 再 true，重启这一页的动画 */
    enter: false,
    /** 图片动画播完才为 true ⇒ 确认按钮淡入（见 WXML 的 opacity 条件类） */
    showConfirm: false,
    /** 主题背景图：最多两层（旧层淡出 + 新层淡入），过渡结束摘掉旧的 */
    bgLayers: [] as FlowBgLayer[],
  },

  observers: {
    'show, steps': function (show: boolean, steps: FlowStep[]) {
      if (!show) {
        this.clearTimers()
        /** 关掉后，上一步没跑完的回调 / 卡点音效全部作废 */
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
     *   ① 先收起内容和按钮（否则新图会在旧动画尾帧上"闪"一下）
     *   ② 背景图按 planBgLayers 加一层 / 淡出旧层
     *   ③ 下一帧点亮新层 + 触发图片动画 + 播这一步的音效
     *   ④ 等 animationMs 后放确认按钮；等 THEME_MS 后摘掉淡出的背景层
     */
    showStep(index: number, steps: FlowStep[]): void {
      const list = Array.isArray(steps) ? steps : []
      const view = normalizeFlowStep(list[index], index)
      const p = priv(this)
      this.clearTimers()
      const seq = ++p.stepSeq
      const plan = planBgLayers(this.data.bgLayers, view.theme.image, 'bg' + ++p.bgSeq)
      this.setData(
        {
          index,
          total: list.length,
          current: view,
          enter: false,
          showConfirm: false,
          bgLayers: plan.layers,
        },
        () => {
          if (seq !== p.stepSeq) return
          this.setData({ enter: true }, () => {
            if (seq !== p.stepSeq) return
            /** ⭐ 音效按 at 卡点：火焰先响一声"点着"，大火焰爆开再响一声 */
            for (const cue of view.cues) {
              if (cue.at <= 0) {
                playSound(cue.src)
                continue
              }
              const timer = setTimeout(() => {
                p.cueTimers = p.cueTimers.filter((t) => t !== timer)
                if (seq !== p.stepSeq) return
                playSound(cue.src)
              }, cue.at)
              p.cueTimers.push(timer)
            }
            if (plan.added) {
              this.setData({
                bgLayers: this.data.bgLayers.map((l) =>
                  l.key === plan.added ? { ...l, on: true } : l,
                ),
              })
            }
            p.confirmTimer = setTimeout(() => {
              p.confirmTimer = null
              if (seq !== p.stepSeq) return
              this.setData({ showConfirm: true })
            }, view.animationMs)
            p.pruneTimer = setTimeout(() => {
              p.pruneTimer = null
              if (seq !== p.stepSeq) return
              this.setData({ bgLayers: pruneBgLayers(this.data.bgLayers) })
            }, THEME_MS)
          })
        },
      )
      this.triggerEvent('change', { index, key: view.key, total: list.length })
    },

    clearTimers(): void {
      const p = priv(this)
      for (const timer of p.cueTimers) clearTimeout(timer)
      p.cueTimers = []
      if (p.confirmTimer) {
        clearTimeout(p.confirmTimer)
        p.confirmTimer = null
      }
      if (p.pruneTimer) {
        clearTimeout(p.pruneTimer)
        p.pruneTimer = null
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
      /** 按钮淡入前（pointer-events-none）也不吃点击 —— 双保险 */
      if (!this.data.showConfirm) return
      const steps = (this.data.steps ?? []) as FlowStep[]
      const index = Number(this.data.index) || 0
      const last = index + 1 >= steps.length
      this.triggerEvent('confirm', {
        key: this.data.current.key,
        index,
        last,
      })
      if (last) {
        this.triggerEvent('done')
        return
      }
      this.showStep(index + 1, steps)
    },
    noop() {},
  },
})
