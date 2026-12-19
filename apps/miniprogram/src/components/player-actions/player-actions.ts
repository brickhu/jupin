/**
 * ⭐ 句子屏右侧功能按钮（只展示）：收藏 / 分享 / 详情。
 *
 * ⚠️ 它**不发请求、不改状态**：收藏与详情只抛事件，开关和副作用在父组件。
 * ⚠️ 用 <view> 而不是 <button>：这两个按钮不需要原生按钮语义，用 view 可以直接
 *    用工具类表达（原 <button> 需要一段 !important 的默认皮肤重置）。
 * ⚠️ 分享（prd §7.11b）只抛 `share` 事件：底部菜单挂在**页面根节点**
 *    （`half-screen-dialog` 是 fixed，放进被 transform 的 swiper / 动画容器里会错位）。
 */
Component({
  properties: {
    fav: { type: Boolean, value: false },
  },

  methods: {
    onFav(): void {
      this.triggerEvent('fav')
    },
    onDetail(): void {
      this.triggerEvent('detail')
    },
    /** 分享：菜单由页面弹（这里不碰 wx，也不生成卡片） */
    onShare(): void {
      this.triggerEvent('share')
    },
    /** 吞掉 taps：组件内部的按钮已经各自 catch，这里再兜一层，防止冒泡到句子屏的 onSlideTap */
    noop(): void {},
  },
})
