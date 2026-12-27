/**
 * ⭐ 参与者信息（只展示）：头像堆叠 + 「N人跟读」（可点名关注的人）+ ›。
 *    ⚠️ 人数还没拉到（peopleText 为空）时，末尾的 › 显示成 spinner（loading）。
 *
 * ⚠️ 它**不判断状态、不发请求**：拿当前屏的数据，点击 / 头像加载完只抛事件。
 * ⚠️ slideIndex 是必须的：头像加载完要把 "第几屏、第几个头像" 报回去，
 *    父组件据此更新 avaLoaded（不能只报 j，否则不知道是哪一屏）。
 */
Component({
  properties: {
    slideIndex: { type: Number, value: 0 },
    avaItems: { type: Array, value: [] as string[] },
    avaLoaded: { type: Array, value: [] as boolean[] },
    peopleText: { type: String, value: '' },
  },

  methods: {
    onAvaLoad(e: WechatMiniprogram.CustomEvent): void {
      const j = Number((e.currentTarget.dataset as { j?: number }).j)
      if (!Number.isFinite(j)) return
      this.triggerEvent('avload', { i: this.data.slideIndex, j })
    },

    onOpenBoard(): void {
      this.triggerEvent('openboard')
    },
  },
})
