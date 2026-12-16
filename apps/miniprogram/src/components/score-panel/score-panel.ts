/**
 * 分值面板：三条分值条 + 右侧超大总分。
 *
 * ⚠️ 动画只写 data，CSS 负责过渡：
 *   · 三条分条在 score-bar 里 width:0 → pct（错开 80ms）；
 *   · 总分逐位滚轮从 0 滚到目标（00.0 → 98.9）：每格 0–9 竖排，只改 translateY。
 * 不再挂 score-rings 的环卡：这里是确认页专用的新版布局。
 */
import { scoreDigitsOf } from '../../lib/score-digits'

const COLORS: Record<string, { color: string; track: string }> = {
  standard: { color: 'var(--colors-energy)', track: 'rgba(139,92,246,0.16)' },
  accuracy: { color: 'var(--colors-accent)', track: 'rgba(239,114,3,0.14)' },
  fluency: { color: 'var(--colors-success)', track: 'rgba(33,185,155,0.16)' },
}

const timers = new WeakMap<object, ReturnType<typeof setTimeout>>()
type BarRow = { key: string; label: string; value: string; pct: number; color: string; track: string; delay: number }

Component({
  options: { virtualHost: true },
  properties: {
    /** 一位小数的总分文本，如 '98.9' */
    score: { type: String, value: '0.0' },
    /** renderParts 的输出：{ key,label,value,pct }[]；只取地道/精准/流利 */
    dims: { type: Array, value: [] },
  },
  data: {
    rows: [] as BarRow[],
    rollDigits: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    showHundred: false,
    digitHundred: 0,
    digitTens: 0,
    digitOnes: 0,
    digitTenths: 0,
  },
  lifetimes: {
    attached() {
      this.prepareDims()
      this.rollScore()
    },
    detached() {
      const t = timers.get(this)
      if (t) clearTimeout(t)
    },
  },
  observers: {
    dims() {
      this.prepareDims()
    },
    score() {
      this.rollScore()
    },
  },
  methods: {
    prepareDims() {
      const dims = (this.data.dims || []) as { key?: string; label?: string; value?: string; pct?: number }[]
      this.setData({
        rows: dims.slice(0, 3).map((d, i) => {
          const key = String(d.key ?? '')
          const c = COLORS[key] ?? { color: 'var(--colors-page-on)', track: 'rgba(23,18,23,0.12)' }
          return {
            key,
            label: String(d.label ?? ''),
            value: String(d.value ?? '—'),
            pct: Math.max(0, Math.min(100, Number(d.pct) || 0)),
            color: c.color,
            track: c.track,
            delay: i * 80,
          }
        }),
      })
    },
    /** 先置 0（CSS 起点 00.0），下一拍才把数字滚到目标 */
    rollScore() {
      const old = timers.get(this)
      if (old) clearTimeout(old)
      const t = scoreDigitsOf(this.data.score)
      this.setData({ showHundred: t.showHundred, digitHundred: 0, digitTens: 0, digitOnes: 0, digitTenths: 0 })
      timers.set(
        this,
        setTimeout(() => {
          this.setData({ digitHundred: t.hundred, digitTens: t.tens, digitOnes: t.ones, digitTenths: t.tenths })
        }, 90),
      )
    },
  },
})
