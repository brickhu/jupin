import * as overlayPause from '../../lib/overlay-pause'
import {
  clampDragOffset,
  dragGrowStyle,
  effectiveWindowMode,
  grabBarStyle,
  hasStepHeight,
  normalizeWindowMetrics,
  shouldCloseOnDrag,
  shouldCollapseOnDrag,
  shouldExpandOnDrag,
  windowStyleOf,
  type HalfScreenMode,
  type HalfScreenWindowMetrics,
} from './half-screen-dialog-model'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ 半屏弹窗（独立探索组件）：按 grabber 分两类窗口，不再按头部样式分支。
 *
 * - 两类窗口：
 *   · 无 grabber 的 titlebar 半屏：默认 fit-content（内容撑高，最大 85vh）；显式 fixed + height 固定高。
 *   · grabber 窗口：fit-content（内容撑高、上限 85vh、不可上滑）或 large（默认屏幕高度减状态条高）。
 *     large + height 是两段式：初始 height，上滑展开到 large 全高；设置高度一律允许上滑为全屏。
 *   grabber 窗口默认没有 titlebar（title 失效）；只有 titlebar 插槽能提供自定义标题条。
 * - 关闭统一：先 `setData({ show:false })` 走收起动画，再 `triggerEvent('close')`；父级只需要在
 *   close 里清掉自己用于重新打开的开关。组件同时响应父级把 show 设为 false。
 * - 只有 titlebar 标题条（默认左标题、右关闭）；title 为空且没有自定义 titlebar 时不显示标题条。
 *   grabber 生效时默认标题条隐藏、title 失效，要标题只能传 titlebar 插槽。
 * - 仅保留 titlebar / content / footer 槽位（默认槽也作为 content）；不提供 desc/tips/actions/footer-extra。
 * - 底部安全区统一落在面板，顶部安全区由 statusBarHeight（large 高度及顶部定位）保证。
 * 业务浮层已统一迁到本组件（B335），旧 bottom-sheet 已删除（B342）。
 */
const ANIM_MS = 220
const NEXT_FRAME_MS = 20
const GRAB_BAR_BASE_STYLE = 'opacity:var(--opacity-20);'
/** 手指移动小于它时仍算单击（与 WeUI 拖动后吞 tap 的 slop 一致）。 */
const DRAG_TAP_SLOP_PX = 4
const DEFAULT_METRICS = normalizeWindowMetrics(null)

interface Internals {
  openTimer: ReturnType<typeof setTimeout> | null
  closeTimer: ReturnType<typeof setTimeout> | null
  dragStartY: number
  dragDeltaY: number
  dragOffset: number
  dragActive: boolean
  dragMoved: boolean
  /** 这一次拖动从哪开始：handle=抓手条；panel=面板空白；content=scroll-view 边界交接。 */
  dragSource: '' | 'handle' | 'panel' | 'content'
  /** content 区内触摸：先让 scroll-view 滚，到边界才交给面板拖动。 */
  contentTouchActive: boolean
  contentStartY: number
  contentStartScrollTop: number
  contentDidScroll: boolean
  scrollTop: number
  scrollHeight: number
  scrollViewHeight: number
  settleTimer: ReturnType<typeof setTimeout> | null
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.openTimer === undefined) p.openTimer = null
  if (p.closeTimer === undefined) p.closeTimer = null
  if (p.dragStartY === undefined) p.dragStartY = 0
  if (p.dragDeltaY === undefined) p.dragDeltaY = 0
  if (p.dragOffset === undefined) p.dragOffset = 0
  if (p.dragActive === undefined) p.dragActive = false
  if (p.dragMoved === undefined) p.dragMoved = false
  if (p.dragSource === undefined) p.dragSource = ''
  if (p.contentTouchActive === undefined) p.contentTouchActive = false
  if (p.contentStartY === undefined) p.contentStartY = 0
  if (p.contentStartScrollTop === undefined) p.contentStartScrollTop = 0
  if (p.contentDidScroll === undefined) p.contentDidScroll = false
  if (p.scrollTop === undefined) p.scrollTop = 0
  if (p.scrollHeight === undefined) p.scrollHeight = 0
  if (p.scrollViewHeight === undefined) p.scrollViewHeight = 0
  if (p.settleTimer === undefined) p.settleTimer = null
  return p
}

/** 读窗口信息；读不到时返回带兜底状态条高度的 metrics，style 会退用 top+bottom。 */
const readWindowMetrics = (): HalfScreenWindowMetrics => {
  try {
    const w = wx as unknown as {
      getWindowInfo?: () => { statusBarHeight?: unknown; screenHeight?: unknown; windowHeight?: unknown }
      getSystemInfoSync?: () => { statusBarHeight?: unknown; screenHeight?: unknown; windowHeight?: unknown }
    }
    const info = typeof w.getWindowInfo === 'function' ? w.getWindowInfo() : w.getSystemInfoSync?.()
    return normalizeWindowMetrics(info ?? null)
  } catch {
    return DEFAULT_METRICS
  }
}

/** 清掉拖动与回弹状态（开关切换、抓手配置变化时都走它）。 */
const resetDrag = (ctx: unknown) => {
  const p = priv(ctx)
  if (p.settleTimer !== null) clearTimeout(p.settleTimer)
  p.settleTimer = null
  p.dragStartY = 0
  p.dragDeltaY = 0
  p.dragOffset = 0
  p.dragActive = false
  p.dragMoved = false
  p.dragSource = ''
  p.contentTouchActive = false
  p.contentStartY = 0
  p.contentStartScrollTop = 0
  p.contentDidScroll = false
}

Component({
  options: { multipleSlots: true, virtualHost: true },

  properties: {
    /** 显示开关；关闭动作统一由组件 setData({show:false}) 后抛 close，父级也可直接置 false 关闭。 */
    show: {
      type: Boolean,
      value: false,
      observer(value: boolean) {
        this.toggle(value === true)
        /**
         * ⭐ 与旧 bottom-sheet 同一条约定：浮层盖上来 ⇒ 原声暂停；关掉不自动恢复。
         * ⚠️ 计数只在 show 真正翻转时配对，初次挂载的 false 不能扣。
         */
        if (value === true && !this.data.overlayCounted) {
          this.setData({ overlayCounted: true })
          overlayPause.overlayShown()
        } else if (value !== true && this.data.overlayCounted) {
          this.setData({ overlayCounted: false })
          overlayPause.overlayHidden()
        }
      },
    },
    /** 默认标题；与 titlebar 插槽同时传入时以插槽为准；grabber 生效时忽略 title。空标题且没有插槽 → 标题条不显示。 */
    title: { type: String, value: '' },
    /** 是否显示默认标题条右侧的关闭按钮。 */
    closable: { type: Boolean, value: true },
    /** 是否显示遮罩。 */
    mask: { type: Boolean, value: true },
    /** 是否允许点击遮罩请求关闭。 */
    maskClosable: { type: Boolean, value: true },
    /** 窗口模式：fit-content（默认）| large | fixed（titlebar 固定高度）。grabber 窗口只有 fit-content / large。 */
    mode: { type: String, value: 'fit-content' },
    /** 高度（CSS 长度或数字 px）：fixed 固定高；grabber + large 时是两段式的第一段，空 = 直接全屏。 */
    height: { type: String, value: '' },
    /** 可选抓手：开启即进入 grabber 窗口；可点击快速下滑一步或关闭、可拖动。 */
    grabber: { type: Boolean, value: false },
  },

  data: {
    copy: COPY.components.halfScreenDialog,
    mounted: false,
    entered: false,
    /** 当前生效的窗口模式（normalize 后的结果，WXML 条件与拖动判断都读它）。 */
    windowMode: 'fit-content' as HalfScreenMode,
    windowMetrics: DEFAULT_METRICS,
    windowStyle: windowStyleOf({ mode: 'fit-content', metrics: DEFAULT_METRICS }),
    expanded: false,
    /** 是否处于全屏态（large 无 height，或 large+height 已 expanded）：用于显示收起按钮。 */
    grabberFull: false,
    /** 灰色条态：向下拖动后置 true（全屏态下收起按钮隐藏、灰条显示），向上拖动 / 收起 / 关闭时复位。 */
    grabberShowBar: false,
    /** 是否已向 overlay-pause 登记过「浮层盖着」 */
    overlayCounted: false,
    panelStyle: '',
    grabBarStyle: GRAB_BAR_BASE_STYLE,
  },

  observers: {
    'mode, height, grabber, expanded'() {
      this.syncWindowStyle()
    },
  },

  lifetimes: {
    attached() {
      const metrics = readWindowMetrics()
      this.setData({ windowMetrics: metrics })
      this.syncWindowStyle(metrics)
      if (this.data.show === true) {
        this.toggle(true)
        if (!this.data.overlayCounted) {
          this.setData({ overlayCounted: true })
          overlayPause.overlayShown()
        }
      }
    },
    detached() {
      const p = priv(this)
      if (p.openTimer !== null) clearTimeout(p.openTimer)
      if (p.closeTimer !== null) clearTimeout(p.closeTimer)
      p.openTimer = null
      p.closeTimer = null
      resetDrag(this)
    },
  },

  methods: {
    /** 根据 mode/height/expanded 算出真正生效的窗口样式；同时规范化非法 / 失效的 expanded。 */
    syncWindowStyle(metrics?: HalfScreenWindowMetrics) {
      const m = metrics ?? this.data.windowMetrics
      const windowMode = effectiveWindowMode(this.data.mode, this.data.grabber)
      const expanded =
        windowMode === 'large' && hasStepHeight(this.data.height) && this.data.expanded === true
      const windowStyle = windowStyleOf({
        mode: windowMode,
        height: this.data.height,
        expanded,
        metrics: m,
      })
      const grabberFull = windowMode === 'large' && (!hasStepHeight(this.data.height) || expanded)
      const patch: Record<string, unknown> = {}
      if (this.data.windowMode !== windowMode) patch.windowMode = windowMode
      if (this.data.windowStyle !== windowStyle) patch.windowStyle = windowStyle
      if (this.data.expanded !== expanded) patch.expanded = expanded
      if (this.data.grabberFull !== grabberFull) patch.grabberFull = grabberFull
      if (Object.keys(patch).length) this.setData(patch)
    },

    canGrab(): boolean {
      return this.data.grabber === true
    },

    /** 统一的关闭入口：先把 show 置 false（走动画），再向外抛 close。 */
    requestClose(source: string) {
      this.setData({ show: false })
      this.triggerEvent('close', { source })
    },

    toggle(open: boolean) {
      const p = priv(this)
      if (p.openTimer !== null) clearTimeout(p.openTimer)
      if (p.closeTimer !== null) clearTimeout(p.closeTimer)
      p.openTimer = null
      p.closeTimer = null
      resetDrag(this)

      if (open) {
        this.setData({
          mounted: true,
          entered: false,
          expanded: false,
          grabberShowBar: false,
          panelStyle: '',
          grabBarStyle: GRAB_BAR_BASE_STYLE,
        })
        this.syncWindowStyle()
        p.openTimer = setTimeout(() => {
          p.openTimer = null
          if (this.data.mounted === true) {
            this.setData({ entered: true })
            this.measureScroll()
          }
        }, NEXT_FRAME_MS)
        return
      }

      if (!this.data.mounted) return
      this.setData({
        entered: false,
        expanded: false,
        grabberShowBar: false,
        panelStyle: '',
        grabBarStyle: GRAB_BAR_BASE_STYLE,
      })
      this.syncWindowStyle()
      p.closeTimer = setTimeout(() => {
        p.closeTimer = null
        this.setData({ mounted: false })
      }, ANIM_MS)
    },

    onMaskTap() {
      if (this.data.mask && this.data.maskClosable) this.requestClose('mask')
    },

    onCloseTap() {
      if (this.data.closable) this.requestClose('button')
    },

    beginDragAt(clientY: number, source: 'handle' | 'panel' | 'content') {
      const p = priv(this)
      if (p.settleTimer !== null) clearTimeout(p.settleTimer)
      p.settleTimer = null
      p.dragStartY = clientY
      p.dragDeltaY = 0
      p.dragOffset = 0
      p.dragActive = true
      p.dragMoved = false
      p.dragSource = source
    },

    /** 抓手条：保留原有入口（行内 catchtouch 绑定，不会冒泡到面板根）。 */
    onDragStart(e: WechatMiniprogram.TouchEvent) {
      if (!this.canGrab()) return
      const touch = e.touches && e.touches[0]
      if (!touch) return
      this.beginDragAt(touch.clientY, 'handle')
    },

    /** 面板所有不可点击空白区都从同一套拖动逻辑起手；单击不在这里触发关闭。 */
    onPanelDragStart(e: WechatMiniprogram.TouchEvent) {
      const p = priv(this)
      if (p.contentTouchActive) return
      if (!this.canGrab()) return
      const touch = e.touches && e.touches[0]
      if (!touch) return
      this.beginDragAt(touch.clientY, 'panel')
    },

    dragMoveTo(clientY: number) {
      if (!this.canGrab()) return
      const p = priv(this)
      if (!p.dragActive) return
      const delta = clientY - p.dragStartY
      const safeDelta = Number.isFinite(delta) ? delta : 0
      p.dragDeltaY = safeDelta
      if (Math.abs(safeDelta) > DRAG_TAP_SLOP_PX) p.dragMoved = true

      /** 未展开且可上滑时：让 height 跟手增长（底边贴底、顶边随手指），不是整块平移。 */
      if (
        safeDelta < 0 &&
        !this.data.expanded &&
        this.data.windowMode === 'large' &&
        hasStepHeight(this.data.height)
      ) {
        p.dragOffset = 0
        this.setData({
          panelStyle: dragGrowStyle(this.data.height, -safeDelta),
          grabBarStyle: grabBarStyle(safeDelta),
          grabberShowBar: safeDelta > 0,
        })
        return
      }

      p.dragOffset = clampDragOffset(delta)
      this.setData({
        panelStyle: 'transform: translateY(' + p.dragOffset + 'px); transition: none;',
        grabBarStyle: grabBarStyle(safeDelta),
        grabberShowBar: safeDelta > 0,
      })
    },

    onDragMove(e: WechatMiniprogram.TouchEvent) {
      const touch = e.touches && e.touches[0]
      if (!touch) return
      this.dragMoveTo(touch.clientY)
    },

    /** scroll-view 滚到顶/底前不抢手势；只在边界继续拖时交给面板。 */
    onContentTouchStart(e: WechatMiniprogram.TouchEvent) {
      if (!this.canGrab()) return
      const touch = e.touches && e.touches[0]
      if (!touch) return
      const p = priv(this)
      p.contentTouchActive = true
      p.contentStartY = touch.clientY
      p.contentStartScrollTop = p.scrollTop
      p.contentDidScroll = false
    },

    onContentScroll(e: WechatMiniprogram.CustomEvent<{ scrollTop?: number; scrollHeight?: number }>) {
      const p = priv(this)
      const detail = e.detail || {}
      const top = Number(detail.scrollTop ?? 0)
      p.scrollTop = top
      if (typeof detail.scrollHeight === 'number' && detail.scrollHeight > 0) p.scrollHeight = detail.scrollHeight
      if (p.contentTouchActive && Math.abs(top - p.contentStartScrollTop) > 1) p.contentDidScroll = true
    },

    onContentTouchMove(e: WechatMiniprogram.TouchEvent) {
      if (!this.canGrab()) return
      const touch = e.touches && e.touches[0]
      if (!touch) return
      const p = priv(this)
      if (!p.contentTouchActive) return
      if (p.dragActive) {
        this.dragMoveTo(touch.clientY)
        return
      }
      const delta = touch.clientY - p.contentStartY
      if (Math.abs(delta) <= DRAG_TAP_SLOP_PX) return

      if (delta > 0) {
        /** 下拉：只有 scroll-view 已经在顶才接走；滚到顶后再拉时用当前位置当起点。 */
        if (p.scrollTop > 0) return
        this.beginDragAt(p.contentDidScroll ? touch.clientY : p.contentStartY, 'content')
        this.dragMoveTo(touch.clientY)
        return
      }

      /** 上拉：只在 large+height 两段式、尚未 expanded、且 scroll-view 已经到底（或根本不滚）时展开。 */
      if (
        this.data.expanded ||
        this.data.windowMode !== 'large' ||
        !hasStepHeight(this.data.height)
      ) return
      const atBottom = p.scrollHeight <= 0 || p.scrollTop + p.scrollViewHeight >= p.scrollHeight - 1
      if (!atBottom) return
      this.beginDragAt(p.contentDidScroll ? touch.clientY : p.contentStartY, 'content')
      this.dragMoveTo(touch.clientY)
    },

    onContentTouchEnd() {
      const p = priv(this)
      p.contentTouchActive = false
      if (p.dragActive && p.dragSource === 'content') this.onDragEnd()
    },

    onContentTouchCancel() {
      const p = priv(this)
      p.contentTouchActive = false
      if (p.dragActive && p.dragSource === 'content') this.onDragCancel()
    },

    onDragEnd() {
      const p = priv(this)
      p.contentTouchActive = false
      if (!p.dragActive) return
      p.dragActive = false
      if (!p.dragMoved) {
        p.dragOffset = 0
        p.dragDeltaY = 0
        if (this.data.grabberShowBar) {
          this.setData({ grabberShowBar: false, grabBarStyle: GRAB_BAR_BASE_STYLE })
        }
        /**
         * ⚠️ 小程序在 catchtouchstart / catchtouchend 的抓手行上不一定补发 tap；
         * 无位移抬手直接当单击走同一逻辑，不依赖 bindtap。位移超过 4px 的拖动已在上面拦住。
         */
        if (p.dragSource === 'handle') this.onGrabberTap()
        return
      }

      if (this.data.expanded) {
        if (shouldCollapseOnDrag(p.dragOffset, true)) {
          this.collapseFromExpanded()
          return
        }
        this.bounceBack()
        return
      }

      if (
        this.data.windowMode === 'large' &&
        hasStepHeight(this.data.height) &&
        shouldExpandOnDrag(p.dragDeltaY, true, false)
      ) {
        p.dragOffset = 0
        p.dragDeltaY = 0
        this.setData({
          expanded: true,
          grabberShowBar: false,
          grabBarStyle: GRAB_BAR_BASE_STYLE,
          panelStyle: 'transition: height ' + ANIM_MS + 'ms ease-out;',
        })
        this.syncWindowStyle()
        this.finishPanelSettle()
        return
      }

      if (shouldCloseOnDrag(p.dragOffset)) {
        p.dragOffset = 0
        p.dragDeltaY = 0
        this.requestClose('drag')
        this.setData({ panelStyle: '', grabBarStyle: GRAB_BAR_BASE_STYLE })
        return
      }

      this.bounceBack()
    },

    /** touchcancel：不是单击，丢掉本次手势并回弹（不能误触展开 / 关闭）。 */
    onDragCancel() {
      const p = priv(this)
      p.contentTouchActive = false
      if (!p.dragActive) return
      p.dragActive = false
      p.dragMoved = false
      p.dragOffset = 0
      p.dragDeltaY = 0
      this.bounceBack()
    },

    /** grabber 单击：展开态只走第一步（收回 large+height 的半屏 step），一步打开的半屏 / 全屏直接关闭。 */
    onGrabberTap() {
      const p = priv(this)
      if (p.dragMoved) {
        p.dragMoved = false
        return
      }
      if (!this.canGrab()) return
      if (this.data.expanded) {
        this.collapseFromExpanded()
        return
      }
      this.requestClose('grabber')
    },

    /** 从 expanded 收回基础 height（large 两段式的第一段；tap 与下拉共用的第一步）。 */
    collapseFromExpanded() {
      const p = priv(this)
      p.dragOffset = 0
      p.dragDeltaY = 0
      this.setData({
        expanded: false,
        grabberShowBar: false,
        grabBarStyle: GRAB_BAR_BASE_STYLE,
        panelStyle: 'transform: translateY(0); transition: transform ' + ANIM_MS + 'ms ease-out, height ' + ANIM_MS + 'ms ease-out;',
      })
      this.syncWindowStyle()
      this.finishPanelSettle()
    },

    bounceBack() {
      /**
       * 回弹只把窗口弹回原位，**不复位 grabberShowBar**：全屏下向下拖动后，
       * 灰色条保持显示并淡回 20% 基线；直到下次向上拖动 / 收起 / 关闭才切回收起按钮。
       * ⚠️ 中途不能因为 grabberFull=true 就把灰色条透明度变 0。
       */
      this.setData({
        panelStyle:
          'transform: translateY(0); transition: transform ' +
          ANIM_MS +
          'ms ease-out, height ' +
          ANIM_MS +
          'ms ease-out;',
        grabBarStyle: GRAB_BAR_BASE_STYLE,
      })
      this.finishPanelSettle()
    },

    finishPanelSettle() {
      const p = priv(this)
      if (p.settleTimer !== null) clearTimeout(p.settleTimer)
      p.settleTimer = setTimeout(() => {
        p.settleTimer = null
        this.setData({ panelStyle: '' })
        this.measureScroll()
      }, ANIM_MS)
    },

    /** 记录 scroll-view 的可滚范围，决定内容区手势该滚动还是该交接给面板拖动。 */
    measureScroll() {
      try {
        const query =
          typeof this.createSelectorQuery === 'function'
            ? this.createSelectorQuery()
            : typeof wx !== 'undefined' && typeof wx.createSelectorQuery === 'function'
              ? wx.createSelectorQuery().in(this)
              : null
        if (!query) return
        query
          .select('#hsd-scroll')
          .fields({ size: true, scrollOffset: true }, (res: unknown) => {
            if (!res) return
            const r = res as { height?: number; scrollHeight?: number; scrollTop?: number }
            const p = priv(this)
            p.scrollTop = Number(r.scrollTop ?? p.scrollTop) || 0
            p.scrollHeight = Number(r.scrollHeight ?? p.scrollHeight) || 0
            p.scrollViewHeight = Number(r.height ?? p.scrollViewHeight) || 0
          })
          .exec()
      } catch {
        /* 拿不到量就退用滚到底的 scroll 事件（scrollHeight 有值后才允许内容上滑展开） */
      }
    },

    noop() {},
  },
})
