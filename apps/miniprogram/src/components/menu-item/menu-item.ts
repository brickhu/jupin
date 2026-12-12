/**
 * ⭐ 单条菜单：图标 + 主文案 + 右侧灰色小字 + 箭头。
 *
 * ⚠️ 小程序不能通过 properties 传函数（setData 会丢掉），
 *    所以 onTap 由宿主用 key + bind:select 处理。
 */
Component({
  options: { virtualHost: true },
  properties: {
    menuKey: { type: String, value: '' },
    icon: { type: String, value: '' },
    text: { type: String, value: '' },
    /** 右侧灰色小字：数量 / 状态（空则不显示） */
    label: { type: String, value: '' },
    disabled: { type: Boolean, value: false },
    /** 最后一条不画下边框 */
    last: { type: Boolean, value: false },
  },
  methods: {
    onTap() {
      if (this.data.disabled) return
      this.triggerEvent('select', { key: this.data.menuKey })
    },
  },
})
