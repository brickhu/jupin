/**
 * ⭐ 句子屏右侧功能按钮（只展示）：收藏 / 分享 / 详情。
 *
 * ⚠️ 它**不发请求、不改状态**：收藏与详情只抛事件，开关和副作用在父组件。
 * ⚠️ 用 <view> 而不是 <button>：这两个按钮不需要原生按钮语义，用 view 可以直接
 *    用工具类表达（原 <button> 需要一段 !important 的默认皮肤重置）。
 *    分享仍必须走 <share>（open-type="share"）。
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
    /** 吞掉 taps：组件内部的按钮已经各自 catch，这里再兜一层，防止冒泡到句子屏的 onSlideTap */
    noop(): void {},
  },
})
