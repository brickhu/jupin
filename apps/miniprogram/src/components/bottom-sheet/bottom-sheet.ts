import * as overlayPause from '../../lib/overlay-pause'
import { registerSheetDrag, unregisterSheetDrag, type SheetDragApi } from '../../lib/sheet-drag'
/**
 * ⭐ **底部抽屉（全站共用）** —— 用户面板 / 已参与战绩面板都挂它。
 *
 * ⚠️ 用户 2026-11-30 的要求：面板的外壳（遮罩 / 抓手 / 上滑动画 / 下拉收起）
 *    必须和用户面板**是同一个组件**，不是各写一份长得像的。
 *
 * ⚠️ `mounted` 与 `entered` 是两个状态，不能合成一个：
 *    mounted 决定「在不在渲染树里」，entered 决定「滑到位没有」——
 *    合成一个就没有动画（元素与最终样式在同一次渲染里生效）。
 */
const SLIDE_MS = 220
/** 抓手往下拖多少 px 判定为「要收起」（clientY 本身就是 px） */
const DRAG_CLOSE_PX = 60
/** 等一帧再翻转状态，过渡才有机会发生 */
const NEXT_FRAME_MS = 20

let dragStartY = 0
let dragOffset = 0
let dragActive = false
/** 这次触摸有没有明显移动过（>4px）—— 有移动就不是 tap，抓手不能当点击收起 */
let dragMoved = false

/** 组件实例上的私有定时器（不参与渲染） */
interface Internals {
  openTimer: ReturnType<typeof setTimeout> | null
  closeTimer: ReturnType<typeof setTimeout> | null
  /** 登记到 lib/sheet-drag 的那份 API（卸载时按同一个引用删） */
  dragApi?: SheetDragApi
}
const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.openTimer === undefined) p.openTimer = null
  if (p.closeTimer === undefined) p.closeTimer = null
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
          overlayPause.overlayShown()
        } else if (!v && this.data.overlayCounted) {
          this.setData({ overlayCounted: false })
          overlayPause.overlayHidden()
        }
      },
    },
    /** 顶部灰色拖拽块（用户面板要；录音面板不要） */
    grab: { type: Boolean, value: true },
    /**
     * ⭐ 内容区桥接用的 key（见 lib/sheet-drag）：内容区在 scrollTop<=0 时
     *    按这个 key 取到本实例的 beginDrag / dragMove / dragEnd。
     *    空串 = 不登记（用户面板 / 分类面板没有可滚内容，不需要）。
     */
    dragKey: { type: String, value: '' },
    /**
     * ⭐ 只允许**抓手**下拉（true）还是整块面板都能下拉（false，默认）。
     *
     * ⚠️ 词典/长内容面板必须给 true：整块面板都有 `catchtouchmove` 时，
     *    里面的 `scroll-view` 会被拖拽逻辑抢走（滚动变成收抽屉）。
     *    给 true 后面板本身不再拦 touchmove，只有抓手那一条会下拉。
     */
    dragFromGrab: { type: Boolean, value: false },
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
    attached() {
      const p = priv(this)
      const key = this.data.dragKey
      if (!key) return
      const api: SheetDragApi = {
        beginDrag: (clientY: number) => this.beginDrag(clientY),
        dragMove: (clientY: number) => this.dragMove(clientY),
        dragEnd: () => this.dragEnd(),
      }
      p.dragApi = api
      registerSheetDrag(key, api)
    },
    detached() {
      const p = priv(this)
      if (p.dragApi) unregisterSheetDrag(this.data.dragKey, p.dragApi)
      if (p.openTimer) clearTimeout(p.openTimer)
      if (p.closeTimer) clearTimeout(p.closeTimer)
    },
  },

  methods: {
    toggle(open: boolean) {
      const p = priv(this)
      if (open) {
        if (p.openTimer) {
          clearTimeout(p.openTimer)
          p.openTimer = null
        }
        if (this.data.entered) return
        /** 内容从页面加载起就已挂载并完成布局，这里只翻 entered 触发 transform */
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
      /**
       * ⚠️ 抓手上的 tap 与拖动共用同一块区域：
       *    往上拖（底部抽屉不允许向上位移）时，手指一抬仍会补一个 tap，
       *    如果直接 close 就会「往上拖 → 抽屉却往下收起」。
       *    移动超过 4px 就吞掉这次 tap。
       */
      if (dragMoved) {
        dragMoved = false
        return
      }
      this.triggerEvent('close')
    },

    /**
     * ⭐ 开始一次整面板拖动（抓手 / 内容区在 scrollTop<=0 时都走这里）。
     *
     * ⚠️ 词卡的 scroll-view 在顶部继续下拉时，由 word-sheet 通过 selectComponent
     *    调这三个方法，把手势从"滚内容"切成"拖面板"；所以它们是公开方法，
     *    不是只有抓手模板能用的私有函数。
     */
    beginDrag(clientY: number) {
      dragStartY = clientY
      dragOffset = 0
      dragActive = true
      dragMoved = false
    },

    /** 拖动中：dy 只允许向下（向上 clamp 成 0），实时写 panelStyle */
    dragMove(clientY: number) {
      if (!dragActive) return
      const dy = clientY - dragStartY
      if (Math.abs(dy) > 4) dragMoved = true
      dragOffset = Math.max(0, dy)
      this.setData({
        panelStyle: 'transform: translateY(' + dragOffset + 'px); transition: none;',
      })
    },

    /** 松手：过阈值收起，否则回弹 */
    dragEnd() {
      if (!dragActive) return
      dragActive = false
      if (dragOffset > DRAG_CLOSE_PX) {
        /** 下拉收起走事件；不能再走 onClose —— 它会因为 dragMoved 把这次拖动当成 tap 吞掉 */
        dragMoved = false
        this.triggerEvent('close')
        this.setData({ panelStyle: '' })
        return
      }
      this.setData({
        panelStyle: 'transform: translateY(0); transition: transform ' + SLIDE_MS + 'ms ease-out;',
      })
      setTimeout(() => this.setData({ panelStyle: '' }), SLIDE_MS)
    },

    onGrabStart(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      this.beginDrag(touch.clientY)
    },

    onGrabMove(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      this.dragMove(touch.clientY)
    },

    onGrabEnd() {
      this.dragEnd()
    },

    noop() {},
  },
})
