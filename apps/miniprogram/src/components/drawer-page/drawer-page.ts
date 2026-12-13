/**
 * ⭐ 带抽屉的页面框架。
 *
 * base / drawer 两个 slot 常驻；抽屉位置只在 SharedValue `offset` 上推进，
 * 组件内部**不 setData**。拖动由面板 touch 事件驱动，整块面板都可拖。
 */
const WORKLET: any = (wx as any).worklet
const { shared, timing } = WORKLET

interface DragState {
  startY: number
  base: number
  dragging: boolean
}
const DRAG = new WeakMap<object, DragState>()

Component({
  options: { multipleSlots: true, styleIsolation: 'apply-shared' },
  properties: {},
  data: {},

  lifetimes: {
    attached() {
      const info = wx.getSystemInfoSync()
      const screen = info.screenHeight
      const self = this as any
      self.screenH = screen
      self.status = Math.max(0, Math.round(info.statusBarHeight || 0))
      self.half = Math.round(screen / 2)
      self.full = self.status
      self.segmented = shared(false)
      self.offset = shared(screen)
    },
    ready() {
      this.bindStyles()
    },
    detached() {
      DRAG.delete(this)
    },
  },

  methods: {
    /** 打开：segmented=false 只用内容高度；true 可在半屏/全屏间停靠 */
    openDrawer(opts: { segmented?: boolean } = {}) {
      const self = this as any
      const segmented = opts.segmented === true
      self.segmented.value = segmented
      self.offset.value = timing(segmented ? self.half : 0, { duration: 220 })
    },

    closeDrawer() {
      const self = this as any
      self.offset.value = timing(self.screenH, { duration: 220 })
      this.triggerEvent('close')
    },

    bindStyles() {
      const self = this as any
      const offset = self.offset
      self.applyAnimatedStyle(
        '#drawer-page-panel',
        () => {
          'worklet'
          return { transform: `translateY(${offset.value}px)` }
        },
        { immediate: true, flush: 'async' },
      )
    },

    onPanelTouchStart(e: WechatMiniprogram.CustomEvent) {
      const self = this as any
      const y = Number((e as any).touches?.[0]?.clientY)
      if (!Number.isFinite(y)) return
      DRAG.set(self, { startY: y, base: self.offset.value, dragging: true })
    },

    onPanelTouchMove(e: WechatMiniprogram.CustomEvent) {
      const self = this as any
      const drag = DRAG.get(self)
      if (!drag?.dragging) return
      const y = Number((e as any).touches?.[0]?.clientY)
      if (!Number.isFinite(y)) return
      const min = self.segmented.value ? self.status : 0
      const next = Math.min(self.screenH, Math.max(min, drag.base + (y - drag.startY)))
      self.offset.value = next
    },

    onPanelTouchEnd() {
      const self = this as any
      const drag = DRAG.get(self)
      if (!drag?.dragging) return
      drag.dragging = false
      const cur = Number(self.offset.value) || 0
      if (self.segmented.value) {
        if (cur > self.half + 60) {
          this.closeDrawer()
          return
        }
        self.offset.value = timing(cur < self.half ? self.full : self.half, { duration: 200 })
        return
      }
      if (cur > 60) {
        this.closeDrawer()
        return
      }
      self.offset.value = timing(0, { duration: 200 })
    },

    requestClose() {
      this.closeDrawer()
    },

    noop() {},
  },
})
