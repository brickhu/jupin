/**
 * ⭐ 菜单组：只渲染 menus 数组，点击后抛 `select`（detail.key）。
 *    menus: [{ key, icon, text, label?, disabled? }]
 *    事件：tap-item（detail.key）
 */
Component({
  options: { virtualHost: true },
  properties: {
    menus: { type: Array, value: [] },
  },
  methods: {
    onTapItem(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('tap-item', e.detail)
    },
  },
})
