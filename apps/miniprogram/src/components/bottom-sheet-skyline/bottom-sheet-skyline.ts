/**
 * ⭐ Skyline 抽屉：SharedValue 全在 created 创建，worklet 只捕获局部 shared 变量。
 *    ⚠️ 完全不用 setData 控制显示/尺寸。
 */
const FRAME_PT_RPX = 48
const CLOSE_PX = 60

function lengthToPx(value: string, windowWidth: number, windowHeight: number): number {
  const v = String(value || '').trim()
  if (v.endsWith('vh')) return (parseFloat(v) / 100) * windowHeight
  if (v.endsWith('rpx')) return (parseFloat(v) * windowWidth) / 750
  if (v.endsWith('px')) return parseFloat(v)
  return 0
}
const frameTopPx = (windowWidth: number) => (FRAME_PT_RPX * windowWidth) / 750
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)

let closeHandler: (() => void) | null = null
function fireClose(): void {
  closeHandler?.()
}

interface SheetState {
  height: string
  closable: boolean
  isOpen: boolean
  maxHeight: number
}
const STATES = new WeakMap<object, SheetState>()
function stateOf(ctx: object): SheetState {
  let st = STATES.get(ctx)
  if (!st) {
    st = { height: '', closable: true, isOpen: false, maxHeight: 0 }
    STATES.set(ctx, st)
  }
  return st
}

Component({
  properties: {},
  data: {},

  lifetimes: {
    created() {
      const { shared } = (wx as any).worklet
      const s = this as any
      s.transY = shared(1000)
      s.halfY = shared(0)
      s.hiddenY = shared(1000)
      s.scrollTop = shared(0)
      s.startPan = shared(true)
      s.canExpand = shared(false)
      s.panelOpacity = shared(0)
      s.maskOpacity = shared(0)
      s.rootZ = shared(-1)
      stateOf(s)
    },
    attached() {
      const info = wx.getSystemInfoSync()
      const s = this as any
      const st = stateOf(s)
      st.maxHeight = Math.max(0, Math.round(info.windowHeight - info.statusBarHeight))
      s.hiddenY.value = st.maxHeight
      s.transY.value = st.maxHeight
    },
    ready() {
      const s = this as any
      const transY = s.transY
      const panelOpacity = s.panelOpacity
      const maskOpacity = s.maskOpacity
      const rootZ = s.rootZ
      this.applyAnimatedStyle(
        '.bs-panel',
        () => {
          'worklet'
          return { transform: `translateY(${transY.value}px)`, opacity: panelOpacity.value }
        },
        { immediate: true, flush: 'async' },
        () => {},
      )
      this.applyAnimatedStyle('.bs-mask', () => {
        'worklet'
        return { opacity: maskOpacity.value }
      })
      this.applyAnimatedStyle('.bs-root', () => {
        'worklet'
        return {
          zIndex: rootZ.value,
          pointerEvents: rootZ.value > 0 ? 'auto' : 'none',
        }
      })
      this.triggerEvent('sheetready')
    },
    detached() {
      if (closeHandler) closeHandler = null
    },
  },

  methods: {
    configure(opts: { height?: string; closable?: boolean }) {
      const st = stateOf(this)
      st.height = opts.height ?? ''
      st.closable = opts.closable ?? true
      this.measureContent()
    },

    setOpen(open: boolean) {
      const s = this as any
      const st = stateOf(s)
      if (!open && !st.isOpen) return
      st.isOpen = open
      const { timing } = (wx as any).worklet
      if (open) {
        closeHandler = () => this.triggerEvent('close')
        s.rootZ.value = 200
        s.panelOpacity.value = 1
        s.maskOpacity.value = 1
        s.transY.value = timing(s.halfY.value, { duration: 200 })
      } else {
        s.panelOpacity.value = 0
        s.maskOpacity.value = 0
        s.transY.value = timing(s.hiddenY.value, { duration: 200 })
        s.rootZ.value = -1
      }
    },

    measureContent() {
      const s = this as any
      const query = this.createSelectorQuery()
      query.select('#bs-content').boundingClientRect((rect) => {
        const info = wx.getSystemInfoSync()
        const raw = Math.ceil(
          (rect as WechatMiniprogram.BoundingClientRectCallbackResult | null)?.height ?? 0,
        )
        const framePt = frameTopPx(info.windowWidth)
        const st = stateOf(s)
        const external = lengthToPx(st.height || '', info.windowWidth, info.windowHeight)
        const max = Number(st.maxHeight || 0)
        const half = Math.max(framePt, Math.min(max, external > 0 ? external : raw + framePt))
        s.halfY.value = max - half
        s.hiddenY.value = max
        s.canExpand.value = external > 0 && raw > half - framePt
        if (st.isOpen) s.transY.value = s.halfY.value
      })
      query.exec()
    },

    handlePan(gestureEvent: WechatMiniprogram.CustomEvent) {
      'worklet'
      const s = this as any
      const state = Number((gestureEvent as any).state)
      const deltaY = Number((gestureEvent as any).deltaY || 0)
      if (state === 2) {
        const cur = s.transY.value
        const next = clamp(cur + deltaY, 0, s.hiddenY.value)
        if (next !== cur) s.transY.value = next
        return
      }
      if (state === 3 || state === 4) {
        const cur = s.transY.value
        const half = s.halfY.value
        if (cur < half / 2 && s.canExpand.value) {
          s.transY.value = (wx as any).worklet.timing(0, { duration: 200 })
          return
        }
        if (cur > half + 60) {
          const close = s.requestClose.bind(s)
          ;(wx as any).worklet.runOnJS(close)()
          return
        }
        s.transY.value = (wx as any).worklet.timing(half, { duration: 200 })
      }
    },

    shouldPanResponse() {
      'worklet'
      return (this as any).startPan.value
    },

    shouldScrollViewResponse(pointerEvent: WechatMiniprogram.CustomEvent) {
      'worklet'
      const s = this as any
      if (s.transY.value > 0) return false
      const deltaY = Number((pointerEvent as any).deltaY || 0)
      const take = s.scrollTop.value <= 0 && deltaY > 0
      s.startPan.value = take
      return !take
    },

    adjustDecelerationVelocity(velocity: number) {
      'worklet'
      return (this as any).scrollTop.value <= 0 ? 0 : velocity
    },

    handleScroll(evt: WechatMiniprogram.CustomEvent) {
      'worklet'
      ;(this as any).scrollTop.value = Number((evt as any).detail?.scrollTop || 0)
    },

    requestClose() {
      this.triggerEvent('close')
    },

    onMaskTap() {
      if (stateOf(this).closable !== false) this.triggerEvent('close')
    },

    noop() {},
  },
})
