/**
 * ⭐⭐ **分享金句的底部菜单**（prd §7.11b）—— 首页浏览态与句子详情页**共用一个组件**。
 *
 * 外壳是统一的 `action-sheet`：标题「分享这一句」，菜单两项：
 *   · 「转发金句给好友」—— `openType: 'share'`：action-sheet 为它渲染原生
 *     `<button open-type="share">`。小程序里只有用户点原生 share button 才能拉起转发面板；
 *     点击同时走 action-sheet 的 select / close，转发内容由**页面**的
 *     `onShareAppMessage` 决定（页面卡片 + 缩略图）。
 *   · 「生成金句分享卡」—— 收到 select(key=card) 后调用 `shareQuoteCard`
 *     （loading → 出图 → 系统图片面板）；action-sheet 自己收起，close 再同步给页面。
 *
 * ⚠️ 菜单挂在**页面根节点**（不是句屏里）：action-sheet 用 fixed 定位，
 *    放进被 transform 的 swiper / 动画容器里会错位。
 * ⚠️ 触发按钮由页面自己摆（句屏右侧那颗 / 详情页底部那条），这里只受控于 `show`。
 */
import { shareQuoteCard } from '../../lib/share-quote-run'
import type { ActionSheetMenuItem } from '../action-sheet/action-sheet-model'
import { COPY } from '../../copy/zh-CN'

const QUOTE_SHARE_MENUS: ActionSheetMenuItem[] = [
  { key: 'forward', label: COPY.messages.components.quoteShare.quoteShareMenusLabel, openType: 'share' },
  { key: 'card', label: COPY.messages.components.quoteShare.quoteShareMenusLabel2 },
]

Component({
  properties: {
    /** 受控开关：关闭时抛 `close`，改不改由页面决定 */
    show: { type: Boolean, value: false },
    articleId: { type: String, value: '' },
    /** 这一句的英文正文（金句卡用） */
    text: { type: String, value: '' },
    translation: { type: String, value: '' },
    coverUrl: { type: String, value: '' },
  },

  data: {
    /** 菜单数据只读；转发项由 action-sheet 渲染成原生 share button。 */
    copy: COPY.components.quoteShare,
    menus: QUOTE_SHARE_MENUS,
  },

  methods: {
    /** action-sheet 的遮罩 / 取消 / 菜单收起都汇总成外层 close，页面据此把 show 置 false。 */
    onClose(): void {
      this.triggerEvent('close')
    },

    /** 菜单动作：生成分享卡走共用函数；转发由原生 share button 自己拉起面板。 */
    onSelect(e: WechatMiniprogram.CustomEvent) {
      const key = String(((e.detail || {}) as { key?: unknown }).key ?? '')
      if (key !== 'card') return
      void shareQuoteCard({
        articleId: this.data.articleId,
        text: this.data.text,
        translation: this.data.translation,
        coverUrl: this.data.coverUrl,
      })
    },
  },
})
