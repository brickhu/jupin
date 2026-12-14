/**
 * ⭐⭐ **分享金句的底部菜单**（prd §7.11b）—— 首页浏览态与句子详情页**共用一个组件**。
 *
 * 两项：
 *   · 「转发金句给好友」—— 这一行本身就是 `<button open-type="share">`：
 *     小程序里只有用户点它才能拉起原生转发面板（`wx.showActionSheet` 做不到，
 *     它的选项只能是文字）；点它的同时把抽屉收起，转发内容由**页面**的
 *     `onShareAppMessage` 决定（页面卡片 + 缩略图）。
 *   · 「生成金句分享卡」—— 关抽屉 → `shareQuoteCard`（loading → 出图 → 系统图片面板）。
 *
 * ⚠️ 菜单挂在**页面根节点**（不是句屏里）：`bottom-sheet` 用 fixed 定位，
 *    放进被 transform 的 swiper / 动画容器里会错位。
 * ⚠️ 触发按钮由页面自己摆（句屏右侧那颗 / 详情页底部那条），这里只受控于 `show`。
 */
import { shareQuoteCard } from '../../lib/share-quote-run'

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

  methods: {
    onClose(): void {
      this.triggerEvent('close')
    },

    /**
     * ⭐ 「转发金句给好友」：open-type="share" 自己会拉起微信转发面板，
     *    这里只负责把抽屉收掉（tap 与 open-type 同时生效）。
     */
    onForward(): void {
      this.triggerEvent('close')
    },

    /** 生成金句分享卡：先收抽屉，再走共用的生成函数（它自己管 loading / 面板 / 失败弹窗） */
    onCard(): void {
      this.triggerEvent('close')
      void shareQuoteCard({
        articleId: this.data.articleId,
        text: this.data.text,
        translation: this.data.translation,
        coverUrl: this.data.coverUrl,
      })
    },
  },
})
