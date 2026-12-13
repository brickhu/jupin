import * as overlayPause from '../../lib/overlay-pause'
/**
 * ⭐ **底部抽屉（全站共用）** —— 用户面板 / 已参与战绩面板都挂它。
 *
 * ⚠️ 用户 2026-11-30 的要求：面板的外壳（遮罩 / 抓手 / 上滑动画 / 下拉收起）
 *    必须和用户面板**是同一个组件**，不是各写一份长得像的。
 *
 * ⚠️ 组件始终挂载；`entered` 只控制滑到位/收起，关闭时不再 wx:if 卸载。
 *    根节点收起时 pointer-events:none，不会挡住底下页面。
 */
const SLIDE_MS = 220
/** 抓手往下拖多少 px 判定为「要收起」（clientY 本身就是 px） */
const DRAG_CLOSE_PX = 60
/** 等一帧再翻转状态，过渡才有机会发生 */
const NEXT_FRAME_MS = 20

let dragStartY = 0
let dragOffset = 0
let dragActive = false

/** 组件实例上的私有定时器（不参与渲染） */
interface Internals {
  openTimer: ReturnType<typeof setTimeout> | null
  pauseTimer: ReturnType<typeof setTimeout> | null
  pauseRegistered: boolean
}
const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.openTimer === undefined) p.openTimer = null
  if (p.pauseTimer === undefined) p.pauseTimer = null
  if (p.pauseRegistered === undefined) p.pauseRegistered = false
  return p
}

Component({
  options: { virtualHost: true },

  properties: {
    /** 受控开关：关闭时抛 `close`，改不改由父组件决定 */
    show: {
      type: Boolean,
      value: false,
      observer(v: boolean) {
        this.toggle(v)
        /**
         * ⭐ **浮层开/关 ⇒ 原声挂起/恢复**（全局登记处，见 lib/overlay-pause.ts）。
         * ⚠️ 放在**外壳组件**里，所有用 bottom-sheet 的浮层都自动生效 ——
         *    不用每个宿主页面记得补一行（用户面板漏过一次）。
         */
        if (v && !this.data.overlayCounted) {
          this.setData({ overlayCounted: true })
          /** 等抽屉动画结束再暂停，避免 player 底栏与展开动画同帧闪 */
          const p = priv(this)
          if (p.pauseTimer) clearTimeout(p.pauseTimer)
          p.pauseTimer = setTimeout(() => {
            p.pauseTimer = null
            if (this.data.overlayCounted) {
              p.pauseRegistered = true
              overlayPause.overlayShown()
            }
          }, SLIDE_MS)
        } else if (!v && this.data.overlayCounted) {
          this.setData({ overlayCounted: false })
          const p = priv(this)
          if (p.pauseTimer) {
            clearTimeout(p.pauseTimer)
            p.pauseTimer = null
          }
          if (p.pauseRegistered) {
            p.pauseRegistered = false
            overlayPause.overlayHidden()
          }
        }
      },
    },
    /** 顶部灰色拖拽块（用户面板要；录音面板不要） */
    grab: { type: Boolean, value: true },
    /**
     * 面板最大高度（CSS 值）—— 默认 78vh；分类面板内容多，传 92vh 让它随内容撑高。
     * ⚠️ `top` > 0 时（录音面板固定顶边）会强制 `max-height:none`，不再用这个值。
     */
    maxHeight: { type: String, value: '78vh' },
    /** 点遮罩能不能关（录音过程中必须关掉，否则一碰遮罩就把录音面板收了） */
    closable: { type: Boolean, value: true },
    /** >0 时固定顶边（px），高度 = 顶边到底部；录音面板用它贴在胶囊下方 */
    top: {
      type: Number,
      value: 0,
      observer(v: number) {
        this.setData({ topStyle: v > 0 ? 'top:' + v + 'px;bottom:0;max-height:none;' : '' })
      },
    },
  },

  data: {
    /** ⭐ 是否已经登记过"浮层盖着"（与 lib/overlay-pause 配对用） */
    overlayCounted: false,
    entered: false,
    /** 拖动时的内联 transform；平时是空串（位置交给 CSS 类） */
    panelStyle: '',
    /** 固定顶边用的内联样式（只在 top > 0 时有值） */
    topStyle: '',
  },

  lifetimes: {
    detached() {
      const p = priv(this)
      if (p.openTimer) clearTimeout(p.openTimer)
      if (p.pauseTimer) clearTimeout(p.pauseTimer)
    },
  },

  methods: {
    toggle(open: boolean) {
      const p = priv(this)
      if (open) {
        if (this.data.entered) return
        p.openTimer = setTimeout(() => {
          this.setData({ entered: true })
          p.openTimer = null
        }, NEXT_FRAME_MS)
      } else {
        if (p.openTimer) {
          clearTimeout(p.openTimer)
          p.openTimer = null
        }
        if (!this.data.entered) return
        this.setData({ entered: false, panelStyle: '' })
      }
    },

    /** 遮罩点击：只有可关闭的抽屉才往外抛（录音面板不走这条） */
    onMaskTap() {
      if (this.data.closable) this.triggerEvent('close')
    },

    onClose() {
      this.triggerEvent('close')
    },

    onGrabStart(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      dragStartY = touch.clientY
      dragOffset = 0
      dragActive = true
    },

    onGrabMove(e: WechatMiniprogram.TouchEvent) {
      if (!dragActive) return
      const touch = e.touches && e.touches[0]
      if (!touch) return
      dragOffset = Math.max(0, touch.clientY - dragStartY)
      this.setData({
        panelStyle: 'transform: translateY(' + dragOffset + 'px); transition: none',
      })
    },

    onGrabEnd() {
      if (!dragActive) return
      dragActive = false
      if (dragOffset > DRAG_CLOSE_PX) {
        this.onClose()
        this.setData({ panelStyle: '' })
        return
      }
      this.setData({
        panelStyle: 'transform: translateY(0); transition: transform ' + SLIDE_MS + 'ms ease-out',
      })
      setTimeout(() => this.setData({ panelStyle: '' }), SLIDE_MS)
    },

    noop() {},
  },
})
