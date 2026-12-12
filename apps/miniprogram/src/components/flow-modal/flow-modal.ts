/**
 * ⭐ 全屏串行提示（受控）：1-N 个「图标 + 标题 + 可选内容」步骤。
 *
 * steps: [{ icon, title, content, tone }]
 *   · 左上角固定显示 <checked-outline> + 当前步 / 总步数
 *   · 中间信息区宽 320px；图标 120px，图标到文字 64px；标题 / 内容间距 16px
 *   · 底部按钮 + 提示与首页 browsing dock 同位置/尺寸
 *   · 最后一步点击后 emit('done')；页面被中断时 emit('interrupt')
 *   · 默认 slot 在内容下方，可放自定义内容
 */
import { getNavMetrics } from '../../lib/nav'
import { playSound } from '../../lib/audio/play'

interface FlowStep {
  icon?: string
  /** 多色图标用图片资源；给了 image 就优先于 icon */
  image?: string
  title?: string
  content?: string
  /** 图标颜色（inline style；动态 class 里的 [ ] 不会被构建改写） */
  color?: string
  /** 展示这一步时播放一次的音效（assets 路径） */
  sound?: string
}

const EMPTY: FlowStep = {
  icon: '',
  title: '',
  content: '',
  color: 'var(--colors-page-on)',
  sound: '',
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
    /** 左上步骤条与胶囊按钮的同一水平线（px，来自系统实时胶囊位置） */
    headerTop: 0,
    headerH: 32,
    /** 每次 step 切换时先 false 再 true，重启 flow-pop 动画 */
    enter: false,
  },

  observers: {
    'show, steps': function (show: boolean, steps: FlowStep[]) {
      if (!show) return
      const list = Array.isArray(steps) ? steps : []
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
    /** 切到某一步：先收起内容，再触发 flow-pop，最后播放该步音效 */
    showStep(index: number, steps: FlowStep[]): void {
      const step = steps[index] ?? EMPTY
      this.setData({ index, total: steps.length, current: step, enter: false }, () => {
        this.setData({ enter: true }, () => {
          const sound = String(this.data.current.sound ?? '').trim()
          if (sound) playSound(sound)
        })
      })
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

    onKnow(): void {
      const steps = (this.data.steps ?? []) as FlowStep[]
      const next = Number(this.data.index) + 1
      if (next >= steps.length) {
        this.triggerEvent('done')
        return
      }
      this.showStep(next, steps)
      this.triggerEvent('change', { index: next })
    },
    noop() {},
  },
})
