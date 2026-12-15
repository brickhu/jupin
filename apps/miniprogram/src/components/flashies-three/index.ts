// @ts-nocheck
import { normalizeFlowStep } from '../flashies/flashies-steps'
import { createThreeStage } from './stage'
import { createThreeUI } from './ui'

let uidSeq = 0
const TRANSIT_MS = 360
const LEAVE_MS = 420

Component({
  properties: { show: { type: Boolean, value: false }, steps: { type: Array, value: [] }, width: { type: Number, value: 0 }, height: { type: Number, value: 0 } },
  data: { uid: '', index: 0, total: 0, activeTitle: '', activeContent: '', confirmText: '', bg: '#59D4B5', fg: '#000', uiOpacity: 1, top: 48 },
  lifetimes: {
    created() { this.setData({ uid: 'x' + ++uidSeq }); this._alive = true },
    attached() {
      const wi = wx.getWindowInfo?.() || {}
      // Three 用 CSS 尺寸 + pixelRatio；旧 XR 的 width/height props 是物理像素，不能直接当 CSS 像素用
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = Math.max(1, Number(wi.pixelRatio) || 2)
    },
    detached() { this._alive = false; this.dispose(); if (this.data.show) this.triggerEvent('interrupt') },
  },
  observers: {
    'show, steps'(show) {
      if (!show) this.dispose()
      else {
        const steps = this.data.steps || []
        this.setData({ total: steps.length, index: 0, uiOpacity: 1 })
        this.showStep(0)
      }
    },
  },
  methods: {
    showStep(i) {
      const steps = this.data.steps || []
      if (!steps.length) return
      const v = normalizeFlowStep(steps[i], i)
      this._view = v
      this.setData({ index: i, activeTitle: v.title, activeContent: v.content, confirmText: v.confirmText || '我知道了', bg: v.theme.bg || '#59D4B5', fg: v.theme.fg || '#000', uiOpacity: 1 })
      this.mountScene(i)
      this.ensureUi()
    },
    ensureUi() {
      if (this._ui) { if (this._view) this._ui.setStep(this._view, this.data.index, this.data.total, this._width, this._height); return }
      const q = this.createSelectorQuery()
      q.select('#f3ui-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        const n = res && res[0] && res[0].node
        if (!n) return
        try { this._ui = createThreeUI(n, this._width, this._height, this._dpr); this._ui.setStep(this._view, this.data.index, this.data.total, this._width, this._height) } catch (e) { console.warn('[flashies-three] ui', e) }
      })
    },
    dispose() {
      if (this._timer) { clearTimeout(this._timer); this._timer = null }
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      try { this._stage?.dispose?.() } catch (e) {}
      try { this._ui?.dispose?.() } catch (e) {}
      this._stage = null; this._ui = null
    },
    mountScene(i) {
      try { this._stage?.dispose?.() } catch (e) {}
      this._stage = null
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      const tries = this._tries || 0; this._tries = tries + 1
      const q = this.createSelectorQuery()
      q.select('#f3c-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        const info = res && res[0]
        if (!info || !info.node) { if (tries < 8) setTimeout(() => this.mountScene(i), 100); return }
        const canvas = info.node
        const w = this._width, h = this._height, dpr = this._dpr
        try { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) } catch (e) {}
        let gl = null; try { gl = canvas.getContext('webgl') } catch (e) {}
        if (!gl) return
        const steps = this.data.steps || []
        try {
          this._stage = createThreeStage(String(steps[i]?.scene || 'cookie'), canvas, gl, w, h, dpr)
          this._started = Date.now()
          this._raf = setInterval(() => { try { this._stage?.renderAt((Date.now() - this._started) / 1000, 0) } catch (e) {} }, 16)
        } catch (e) { console.warn('[flashies-three] stage', e) }
      })
    },
    onCanvasTouch(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0])
      if (t && this._ui && this._ui.hit(t.clientX, t.clientY)) this.onConfirm()
    },
    onConfirm() {
      if (this._busy) return
      this._busy = true
      const steps = this.data.steps || []
      const i = this.data.index
      const last = i >= steps.length - 1
      const v = normalizeFlowStep(steps[i], i)
      this.triggerEvent('confirm', { key: v.key, index: i, last })
      this.setData({ uiOpacity: 0 })
      try { this._ui?.setOpacity(0) } catch (e) {}
      this._timer = setTimeout(() => {
        this._timer = null; this._busy = false
        if (last) {
          this.triggerEvent('done'); this.setData({ uiOpacity: 1 }); try { this._ui?.setOpacity(1) } catch (e) {}
        } else this.splitStep(i + 1)
      }, last ? LEAVE_MS : TRANSIT_MS)
    },
    splitStep(next) { this.showStep(next) },
  },
})
