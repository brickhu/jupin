/**
 * ⭐ 全屏串行提示：1-N 个「图标 + 文字」步骤，逐步点「我知道了」。
 *
 * steps: [{ icon, title, value, caption, button, tone }]
 *   · 只负责展示与步进；不自己隐藏、不碰业务
 *   · 最后一步点击后 emit('done')，由父级收口（隐藏 / 切状态 / re-setData）
 *   · 默认 slot 渲染在文字与按钮之间，可放自定义内容
 *
 * ⚠️ 受控组件：show / steps 都由父级给，组件内部只管 index。
 */
interface FlowStep {
  icon?: string
  title?: string
  value?: string
  caption?: string
  button?: string
  /** 图标颜色类，例如 text-accent / text-warning */
  tone?: string
}

const EMPTY: FlowStep = {
  icon: '',
  title: '',
  value: '',
  caption: '',
  button: '我知道了',
  tone: 'text-page-on',
}

Component({
  options: { virtualHost: true },

  properties: {
    show: { type: Boolean, value: false },
    steps: { type: Array, value: [] as FlowStep[] },
  },

  data: {
    index: 0,
    total: 0,
    current: EMPTY as FlowStep,
  },

  observers: {
    'show, steps': function (show: boolean, steps: FlowStep[]) {
      if (!show) return
      const list = Array.isArray(steps) ? steps : []
      this.setData({ index: 0, total: list.length, current: list[0] ?? EMPTY })
    },
  },

  pageLifetimes: {
    /** 页面被中断（切后台 / 跳走）：让父级把流程收口，避免 Promise 永远挂着 */
    hide() {
      if (this.data.show) this.triggerEvent('interrupt')
    },
  },

  lifetimes: {
    detached() {
      if (this.data.show) this.triggerEvent('interrupt')
    },
  },

  methods: {
    onKnow(): void {
      const steps = (this.data.steps ?? []) as FlowStep[]
      const next = Number(this.data.index) + 1
      if (next >= steps.length) {
        this.triggerEvent('done')
        return
      }
      this.setData({ index: next, current: steps[next] ?? EMPTY })
      this.triggerEvent('change', { index: next })
    },
    noop() {},
  },
})
