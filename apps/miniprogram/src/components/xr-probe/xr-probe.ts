/** 官方 XR-FRAME 小样：Nightly 下已验证能跑；只做能力 / 包体对比，不接业务。 */
Component({
  properties: {
    /** XR-FRAME 需要内部渲染缓冲区的像素宽高（不是 CSS 宽高） */
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },
  data: { ready: false },
  methods: {
    onReady(e: WechatMiniprogram.CustomEvent) {
      console.log('[xr-probe] ready', e?.detail)
      this.setData({ ready: true })
    },
  },
})
