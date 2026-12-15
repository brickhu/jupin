// @ts-nocheck
import { normalizeFlowStep } from '../flashies/flashies-steps'
import { createThreeStage } from './stage'

let uidSeq = 0
const ENTER_MS = 380
const TRANSIT_MS = 360
const LEAVE_MS = 420

Component({
  properties: {
    show: { type: Boolean, value: false },
    steps: { type: Array, value: [] },
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },
  data: { uid: '', index: 0, total: 0, activeTitle: '', activeContent: '', confirmText: '', bg: '#59D4B5', fg: '#000', uiOpacity: 1, top: 48 },
  lifetimes: {
    created() { this.setData({ uid: 'x' + ++uidSeq }); this._alive = true },
    attached() {
      const wi = wx.getWindowInfo?.() || {}
      try { const m = wx.getMenuButtonBoundingClientRect?.(); this.setData({ top: Math.max(24, (m?.top || 24)) }) } catch (e) {}
      this._width = Number(this.data.width) || Number(wi.windowWidth) || 375
      this._height = Number(this.data.height) || Number(wi.windowHeight) || 667
      this._dpr = Math.max(1, Number(wi.pixelRatio) || 2)
    },
    detached() {
      this._alive = false
      this.dispose()
      if (this.data.show) this.triggerEvent('interrupt')
    },
  },
  observers: {
    'show, steps'(show) {
      if (!show) {
        this.dispose()
      } else {
        const steps = this.data.steps || []
        this.setData({ total: steps.length, index: 0 })
        this.showStep(0)
      }
    },
  },
  methods: {
    showStep(i) {
      const steps = this.data.steps || []
      if (!steps.length) return
      const v = normalizeFlowStep(steps[i], i)
      this.setData({ index: i, activeTitle: v.title, activeContent: v.content, confirmText: v.confirmText || '我知道了', bg: v.theme.bg || '#59D4B5', fg: v.theme.fg || '#000', uiOpacity: 1 })
      this.mountScene(i)
    },
    dispose() {
      if (this._timer) { clearTimeout(this._timer); this._timer = null }
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      try { this._stage?.dispose?.() } catch (e) {}
      this._stage = null
    },
    mountScene(i) {
      const go = (canvas, gl, w, h, dpr) => {
        if (!this._alive) return
        this.dispose()
        const steps = this.data.steps || []
        const sceneName = String(steps[i]?.scene || 'cookie')
        try {
          this._stage = createThreeStage(sceneName, canvas, gl, w, h, dpr)
          this._started = Date.now()
          this._raf = setInterval(() => {
            if (!this._alive || !this._stage) return
            const t = (Date.now() - this._started) / 1000
            try { this._stage.renderAt(t, 0) } catch (e) {}
          }, 16)
        } catch (e) { console.warn('[flashies-three] stage', e) }
      }
      const tries = this._tries || 0
      this._tries = tries + 1
      const q = this.createSelectorQuery()
      q.select('#f3c-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        const info = res && res[0]
        if (!info || !info.node) { if (tries < 8) setTimeout(() => this.mountScene(i), 100); return }
        const canvas = info.node
        const w = this._width, h = this._height, dpr = this._dpr
        try { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) } catch (e) {}
        let gl = null
        try { gl = canvas.getContext('webgl') } catch (e) {}
        if (!gl) { console.warn('[flashies-three] no webgl'); return }
        go(canvas, gl, w, h, dpr)
      })
    },
    onConfirm() {
      if (this._busy) return
      this._busy = true
      const steps = this.data.steps || []
      const i = this.data.index
      const last = i >= steps.length - 1
      const current = normalizeFlowStep(steps[i], i)
      this.triggerEvent('confirm', { key: current.key, index: i, last })
      this.setData({ uiOpacity: 0 })
      this._timer = setTimeout(() => {
        this._timer = null
        if (last) {
          this._busy = false
          this.triggerEvent('done')
          this.setData({ uiOpacity: 1 })
        } else {
          this._busy = false
          this.splitStep(i + 1)
        }
      }, last ? LEAVE_MS : TRANSIT_MS)
    },
    splitStep(next) { this.setData({ uiOpacity: 1 }); this.showStep(next) },
  },
})
