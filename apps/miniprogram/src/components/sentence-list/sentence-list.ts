/**
 * ⭐ 句子列表（无限滚动）—— 标签浏览页与「我的收藏」**共用这一张卡**。
 *
 * 它只做四件事：画列表 / 首屏加载 / 空态 / 错误态，并把用户动作原样抛给页面：
 *
 *   · `select`  —— 点了一条：`{ articleId, i }`
 *   · `remove`  —— 点了右上角取消收藏：`{ articleId, i }`（只有 removable 才画）
 *   · `loadmore`—— 滚到底：页面自己去拉下一页（组件不取数）
 *   · `retry`   —— 点了重试：页面自己决定重拉哪一页
 *
 * ## 为什么它长这样
 *
 * · **滚动在组件里**（`scroll-view` + `bindscrolltolower`）：Skyline 没有页面级滚动，
 *   收藏页（WebView）也要同一份无限滚动行为 —— 两页的列表滚动只能有一个实现。
 * · **高度由页面给**（`height` 属性，CSS 长度）：小程序两种引擎下 `scroll-view`
 *   都必须有确定高度才会滚，而「可用高度 = 视口 - 自绘导航栏」只有页面知道。
 * · **卡片只用 scroll-view + flex + 文本**：不用 `backdrop-filter` / `color-mix` /
 *   `float` / `currentColor` / `em` 这些 Skyline 不支持的写法 ⇒ 同一份 WXML/WXSS
 *   在两种渲染器下都能跑（标签页开 Skyline，收藏页仍是 WebView）。
 * · **取消收藏用「♥」文字字形而不是 `ui-icon`**：那个图标是 CSS mask + `currentColor`
 *   + `em`，三点在 Skyline 下都不成立（图标会静默消失）。文字字形两边同形。
 *
 * ⚠️ 它**不取数、不缓存、不改 rows**：数据与分页状态全在页面；
 *    组件再存一份就是「两份真相」。
 */
import type { SentenceRow } from '../../lib/sentence-list'
import { COPY } from '../../copy/zh-CN'

Component({
  data: { copy: COPY.components.sentenceList },
  properties: {
    /**
     * 归一化后的行：`{ articleId, text, translation, bg, fg, fav? }`。
     * ⚠️ 主题色（bg/fg）必须由页面算好：WXML 里不能算颜色，也没有 resolveTheme。
     */
    rows: { type: Array, value: [] },
    /** 首屏 / 翻页请求在飞（首屏 = 页面居中 spinner；已有行 = 底部「正在加载…」） */
    loading: { type: Boolean, value: false },
    /** 错误文案（空串 = 没有错误）。有行时画顶部细提示条，没行时画整块错误态 */
    error: { type: String, value: '' },
    /** 还能不能加载下一页（false ⇒ 底部显示「没有更多了」） */
    more: { type: Boolean, value: false },
    /** 显示右上角「取消收藏」（收藏页传 true；标签浏览页只读） */
    removable: { type: Boolean, value: false },
    /** 空态文案 */
    emptyText: { type: String, value: COPY.messages.components.sentenceList.Value },
    /** 空态上方的字形（可空；收藏页传 ❤，标签页不传） */
    emptyGlyph: { type: String, value: '' },
    /**
     * 列表高度（CSS 长度，如 `calc(100vh - 88px)`）。
     * ⚠️ 必须由页面算：`scroll-view` 没有高度就不滚，两个引擎都一样。
     */
    height: { type: String, value: '100vh' },
  },

  methods: {
    /** 点一条 → 交给页面（页面决定跳哪里 / 回传什么） */
    onSelect(e: WechatMiniprogram.TouchEvent) {
      const i = Number((e.currentTarget.dataset as { i?: number }).i)
      const row = (this.data.rows as SentenceRow[])[i]
      if (!row) return
      this.triggerEvent('select', { articleId: row.articleId, i })
    },

    /**
     * 取消收藏（卡片右上角）。
     * ⚠️ 用 catchtap：不截住的话点按钮会连带触发整张卡的 select（跳走 + 取消同时发生）。
     */
    onRemove(e: WechatMiniprogram.TouchEvent) {
      const i = Number((e.currentTarget.dataset as { i?: number }).i)
      const row = (this.data.rows as SentenceRow[])[i]
      if (!row) return
      this.triggerEvent('remove', { articleId: row.articleId, i })
    },

    /**
     * 滚到底 ⇒ 通知页面拉下一页。
     * ⚠️ 这里先挡两种无效触发：请求还在飞（loading）或已经到底（more=false）。
     *    不挡的话一次触底可能连发好几条请求，最后一条还是空的。
     */
    onScrollToLower() {
      if (this.data.loading || !this.data.more) return
      this.triggerEvent('loadmore')
    },

    /** 重试（错误态 / 顶部错误条都给这一个入口） */
    onRetry() {
      this.triggerEvent('retry')
    },
  },
})
