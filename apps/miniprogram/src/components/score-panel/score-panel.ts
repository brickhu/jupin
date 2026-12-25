/**
 * 分值面板：三条分值条 + 右侧超大总分。
 *
 * ⚠️ 动画只写 data，CSS 负责过渡：
 *   · 三条分条在 score-bar 里 width:0 → pct；
 *   · 总分逐位滚轮从 0 滚到目标（00.0 → 98.9）：每格 0–9 竖排，只改 translateY。
 * ⭐ confirm 入场：`revealDelay`（页面按词数算好的绝对延迟）让上面两套动画一起等词块上完色；
 *    三条分值条与总分滚轮在同一拍起跑（都等于 revealDelay + 180ms），不是逐条错开。
 * 不再挂 score-rings 的环卡：这里是确认页专用的新版布局。
 */
import { scoreDigitsOf } from '../../lib/score-digits'

/**
 * 三个测评维度的颜色 key —— 落到 score-bar 的 bg-assessment-* 工具类（uno.config 的 assessment）。
 * ⚠️ 颜色按统一测评色的画面（参考稿 / 分享卡同款）：标准紫、精确橙、流利青绿。
 *    注意 uno.config 里 #EF7203 的 key 是 assessment.fluency、#21B99B 的 key 是 assessment.accuracy
 *    —— key 名与这里的中文维度名相反，别按 key 名字面硬对（按画面色走）。
 */
type DimTone = 'accent' | 'accuracy' | 'fluency'
const TONE_OF: Record<string, DimTone> = { standard: 'accent', accuracy: 'fluency', fluency: 'accuracy' }

const timers = new WeakMap<object, ReturnType<typeof setTimeout>>()
type BarRow = { key: string; label: string; value: string; pct: number; tone: DimTone; delay: number }

/**
 * score-bar 挂载后 60ms 才写目标 width（自己在 score-bar 里），这里再等 120ms → 180ms；
 * 总分是挂载后 90ms 写目标、WXML 再 transition-delay 90ms → 也是 180ms。
 * 两条链路要对齐，改一个必须同时改另一个。
 */
const BAR_LEAD_MS = 120

Component({
  options: { virtualHost: true },
  properties: {
    /** 一位小数的总分文本，如 '98.9' */
    score: { type: String, value: '0.0' },
    /** renderParts 的输出：{ key,label,value,pct }[]；只取标准/精确/流利 */
    dims: { type: Array, value: [] },
    /** 页面算好的确认页入场延迟（ms）：词块依次上完色后才让分值条 / 总分滚轮起跑 */
    revealDelay: { type: Number, value: 0 },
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
        rows: dims.slice(0, 3).map((d) => {
          const key = String(d.key ?? '')
          return {
            key,
            label: String(d.label ?? ''),
            value: String(d.value ?? '—'),
            pct: Math.max(0, Math.min(100, Number(d.pct) || 0)),
            tone: TONE_OF[key] ?? 'accent',
            delay: BAR_LEAD_MS,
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
