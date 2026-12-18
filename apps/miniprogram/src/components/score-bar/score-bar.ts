/**
 * 分值条：标签 + 彩色轨道 + 数字。
 *
 * ⚠️ 初始宽度固定为 0；挂载/传值后下一拍才写目标宽度，靠 CSS transition 从 0 涨到
 *    pct。不要直接用 width:{{pct}}% —— 首帧就是目标值，不会有动画。
 */
const timers = new WeakMap<object, ReturnType<typeof setTimeout>>()

Component({
  options: { virtualHost: true },
  properties: {
    label: { type: String, value: '' },
    value: { type: String, value: '—' },
    pct: { type: Number, value: 0 },
    /** 维度色：'accent' | 'accuracy' | 'fluency' → WXML 里映射到 bg-assessment-* */
    tone: { type: String, value: 'accent' },
    delay: { type: Number, value: 0 },
    /**
     * ⭐ 紧凑档（排行榜卡片用）：字号 20rpx、条高 12rpx、值宽 54rpx。
     *    默认档给确认页（26rpx / 16rpx / 86rpx）；两处共用同一套 pct 与颜色映射。
     */
    compact: { type: Boolean, value: false },
  },
  data: { width: 0 },
  lifetimes: {
    attached() {
      this.schedule()
    },
    detached() {
      const t = timers.get(this)
      if (t) clearTimeout(t)
    },
  },
  observers: {
    pct() {
      this.schedule()
    },
  },
  methods: {
    schedule() {
      const old = timers.get(this)
      if (old) clearTimeout(old)
      const target = Math.max(0, Math.min(100, Number(this.data.pct) || 0))
      this.setData({ width: 0 })
      timers.set(
        this,
        setTimeout(() => {
          this.setData({ width: target })
        }, 60),
      )
    },
  },
})
