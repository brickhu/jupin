/**
 * ⭐ 菜单组：只渲染 menus 数组，点击后抛 `select`（detail.key）。
 *    menus: [{ key, icon, text, label?, disabled? }]
 */
Component({
  options: { virtualHost: true },
  properties: {
    menus: { type: Array, value: [] },
  },
  methods: {
    onSelect(e: WechatMiniprogram.CustomEvent) {
      this.triggerEvent('select', e.detail)
    },
  },
})
