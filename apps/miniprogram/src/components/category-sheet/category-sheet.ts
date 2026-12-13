Component({
  properties: {
    show: { type: Boolean, value: false },
    category: { type: String, value: '' },
    safeBottom: { type: Number, value: 0 },
  },
  methods: {
    onClose() { this.triggerEvent('close') },
    relayPick(e: WechatMiniprogram.CustomEvent) { this.triggerEvent('pick', e.detail) },
    relaySearch() { this.triggerEvent('search') },
    relayMenu(e: WechatMiniprogram.CustomEvent) { this.triggerEvent('menu', e.detail) },
  },
})
