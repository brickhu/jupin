import * as overlayPause from '../../lib/overlay-pause'
import { normalizeMenus, type ActionSheetRow } from './action-sheet-model'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **ActionSheet 弹出式菜单**（参考 WeUI）：从底部上滑的菜单，遮罩 + 标题 + 菜单 + 取消。
 *
 * 对外契约：
 * - `show` 受控开关；`title` 可选（trim 后为空则不画标题块）；`menus` 为 `{ key?, label, desc?, warn?, disabled?, openType? }`；
 *   `showCancel` 默认 true，`cancelText` 默认「取消」；`maskClosable` 默认 true。
 *   `openType: 'share'` 的可用项渲染为原生 `<button open-type="share">`（其余值忽略），
 *   让需要原生转发按钮的宿主也能复用同一套 ActionSheet 外观与事件。
 * - 用户操作关闭统一走 `dismiss()`：先 `setData({ show:false })` 走收起动画，再抛事件。
 *   点菜单先抛 `select`（`{ key, index, item }`），再抛 `close`（`{ source:'select', key, index, item }`）；
 *   遮罩 / 取消只抛 `close`（`{ source:'mask' | 'cancel' }`）。
 * - 父级把 `show` 从 true 改成 false（非组件自关闭）只播收起动画、不抛 `close`。
 * - 打开时向全局 `overlay-pause` 登记（暂停原声），关闭 / 卸载时配对扣回；关掉不自动恢复播放。
 * - 面板高度随内容自适应（不设固定高度），底部贴底；面板盖住时 catchtouchmove 挡底页滚动；
 *   遮罩与面板是兄弟，面板内点击用 catchtap 截住。
 *
 * ⚠️ 隐藏过程靠 mounted / entered 两态：先挂载、下一帧再翻 entered，才有 220ms 上滑动画；
 *    收起则先翻 entered，动画结束再摘 mounted。
 * ⚠️ 样式只走 WXML + UnoCSS，不建 WXSS；`action-sheet.json` 必须有 styleIsolation:apply-shared。
 */
const ANIM_MS = 220
const NEXT_FRAME_MS = 20

interface Internals {
  openTimer: ReturnType<typeof setTimeout> | null
  closeTimer: ReturnType<typeof setTimeout> | null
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
    /** 显示开关：组件自关闭时先置 false 再抛 close；父级同步 show=false 即可。 */
    show: {
      type: Boolean,
      value: false,
      observer(value: boolean) {
        this.toggle(value === true)
        this.syncOverlay(value === true)
      },
    },
    /** 可选标题（居中说明文字）；空串 / 只有空白 / 未传都不画标题块。 */
    title: {
      type: String,
      value: '',
      observer(value: string) {
        this.syncTitle(value)
      },
    },
    /** 菜单项数组；文本只取 label，异常项在 normalizeMenus 里丢弃；openType 只认 'share'。 */
    menus: {
      type: Array,
      value: [],
      observer(value: unknown) {
        this.syncMenus(value)
      },
    },
    /** 是否显示底部取消项。 */
    showCancel: { type: Boolean, value: true },
    /** 取消项文字；空串即使 showCancel=true 也不渲染。 */
    cancelText: { type: String, value: COPY.messages.common.cancel },
    /** 点遮罩是否关闭。 */
    maskClosable: { type: Boolean, value: true },
  },

  data: {
    mounted: false,
    entered: false,
    overlayCounted: false,
    /** 归一化后的标题：trim 后为空则 WXML 整块不渲染（不留 padding / 分隔线）。 */
    titleText: '',
    rows: [] as ActionSheetRow[],
  },

  lifetimes: {
    attached() {
      this.syncTitle(this.data.title)
      this.syncMenus(this.data.menus)
      if (this.data.show === true) {
        this.toggle(true)
        this.syncOverlay(true)
      }
    },
    detached() {
      const p = priv(this)
      if (p.openTimer !== null) clearTimeout(p.openTimer)
      if (p.closeTimer !== null) clearTimeout(p.closeTimer)
      p.openTimer = null
      p.closeTimer = null
      /** 浮层计数必须配对：组件在打开态被卸掉时补一次 hidden，不能把全局计数漏高。 */
      if (this.data.overlayCounted) overlayPause.overlayHidden()
    },
  },

  methods: {
    syncTitle(raw: unknown) {
      const next = typeof raw === 'string' ? raw.trim() : ''
      if (this.data.titleText !== next) this.setData({ titleText: next })
    },

    syncMenus(raw: unknown) {
      this.setData({ rows: normalizeMenus(raw) })
    },

    /** 只按真正翻转配对登记，挂载时的初始 false 不能多扣。 */
    syncOverlay(open: boolean) {
      if (open && !this.data.overlayCounted) {
        this.setData({ overlayCounted: true })
        overlayPause.overlayShown()
      } else if (!open && this.data.overlayCounted) {
        this.setData({ overlayCounted: false })
        overlayPause.overlayHidden()
      }
    },

    /** 挂载 / 收起动画；连续切换时旧定时器先取消，避免上一轮把新一轮收回去。 */
    toggle(open: boolean) {
      const p = priv(this)
      if (p.openTimer !== null) clearTimeout(p.openTimer)
      if (p.closeTimer !== null) clearTimeout(p.closeTimer)
      p.openTimer = null
      p.closeTimer = null

      if (open) {
        this.setData({ mounted: true, entered: false })
        p.openTimer = setTimeout(() => {
          p.openTimer = null
          if (this.data.mounted === true) this.setData({ entered: true })
        }, NEXT_FRAME_MS)
        return
      }

      if (!this.data.mounted) return
      this.setData({ entered: false })
      p.closeTimer = setTimeout(() => {
        p.closeTimer = null
        this.setData({ mounted: false })
      }, ANIM_MS)
    },

    /** 只有当前确实打开时才允许关闭；返回 false 的重复点击不再抛事件。 */
    dismiss(): boolean {
      if (this.data.show !== true) return false
      this.setData({ show: false })
      return true
    },

    onMaskTap() {
      if (this.data.maskClosable !== true) return
      if (this.dismiss()) this.triggerEvent('close', { source: 'mask' })
    },

    onCancelTap() {
      if (this.dismiss()) this.triggerEvent('close', { source: 'cancel' })
    },

    onItemTap(e: WechatMiniprogram.TouchEvent) {
      const index = Number((e.currentTarget.dataset as { index?: unknown }).index)
      const item =
        Number.isInteger(index) && index >= 0 ? this.data.rows[index] : undefined
      if (!item || item.disabled) return
      if (!this.dismiss()) return
      const detail = { key: item.key, index, item }
      this.triggerEvent('select', detail)
      this.triggerEvent('close', { source: 'select', ...detail })
    },

    noop() {},
  },
})
