/**
 * ⭐ 带抽屉的页面框架。
 *
 * base / drawer 两个 slot 与 mask 同属一棵组件树；抽屉状态只在
 * SharedValue 上推进，组件内部**不 setData**，避免 worklet 绑定后
 * 实例被冻结导致显隐失效。
 */
const WORKLET: any = (wx as any).worklet
const { shared, timing, runOnJS } = WORKLET
let closeCb: (() => void) | null = null
function fireDrawerClose(): void {
  closeCb?.()
}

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
      self.maskY = shared(screen)
      closeCb = () => this.closeDrawer()
    },
    ready() {
      this.bindStyles()
    },
    detached() {
      closeCb = null
    },
  },

  methods: {
    /** 打开：segmented=false 只用半屏（内容高度）；true 可在半屏/全屏间停靠 */
    openDrawer(opts: { segmented?: boolean } = {}) {
      const self = this as any
      const segmented = opts.segmented === true
      self.segmented.value = segmented
      const target = segmented ? self.half : 0
      self.maskY.value = timing(0, { duration: 220 })
      self.offset.value = timing(target, { duration: 220 })
    },

    closeDrawer() {
      const self = this as any
      self.maskY.value = timing(self.screenH, { duration: 220 })
      self.offset.value = timing(self.screenH, { duration: 220 })
      this.triggerEvent('close')
    },

    bindStyles() {
      const self = this as any
      const offset = self.offset
      const maskY = self.maskY
      self.applyAnimatedStyle(
        '#drawer-page-panel',
        () => {
          'worklet'
          return { transform: `translateY(${offset.value}px)` }
        },
        { immediate: true, flush: 'async' },
      )
      self.applyAnimatedStyle(
        '#drawer-page-mask',
        () => {
          'worklet'
          return { transform: `translateY(${maskY.value}px)` }
        },
        { immediate: true, flush: 'async' },
      )
    },

    handlePan(e: WechatMiniprogram.CustomEvent) {
      'worklet'
      const state = Number((e as any).state)
      const dy = Number((e as any).deltaY || 0)
      const self = this as any
      if (state === 2) {
        const min = self.segmented.value ? self.status : 0
        const next = Math.min(self.screenH, Math.max(min, self.offset.value + dy))
        if (next !== self.offset.value) self.offset.value = next
        return
      }
      if (state === 3 || state === 4) {
        const cur = self.offset.value
        if (self.segmented.value) {
          if (cur > self.half + 60) {
            runOnJS(fireDrawerClose)()
            return
          }
          self.offset.value = timing(cur < self.half ? self.full : self.half, { duration: 200 })
          return
        }
        if (cur > 60) {
          runOnJS(fireDrawerClose)()
          return
        }
        self.offset.value = timing(0, { duration: 200 })
      }
    },

    requestClose() {
      this.closeDrawer()
    },

    noop() {},
  },
})
