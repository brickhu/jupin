// @ts-nocheck
/**
 * flashies-three —— 全屏 Three.js 闪屏（共享 Scene 真 3D 舞台 + 全屏 HUD canvas）。
 *
 * 结构：
 *   · #f3c 全屏 WebGL canvas（100vw×100vh）：shared-stage.ts 里一个 Scene 放三个槽位的模型 root，
 *     一台 PerspectiveCamera 沿 timeline.ts 的 F3 机位规则做 enter / ui-in / hold / transit / leave 运镜；
 *     不再用方块画布 + CSS transform/scale 近似转场。3D canvas 保持透明，主题底色由外层 view 提供并逐帧 tween；
 *     XR 同款整屏 bglight 径向浅色光层（flashies-bglight.png）是外层 view 里的一张普通 <image>，垫在两张原生
 *     canvas 下面、opacity 跟底色 alpha 同步（微信 canvas 叠放顺序见 shared-stage 文件头的平台陷阱）。
 *   · #f3ui 全屏透明 HUD canvas：ui.ts 的 CanvasTexture 标题 / 正文 / 按钮 / 步骤条，点击命中仍走 hit()。
 *   · 本文件是流程状态机与时钟：阶段切换时把 (index, phase, startMs) 交给 shared stage，
 *     每帧用同一个 Date.now() 调 renderAt；UI 的淡入淡出也由这里按阶段驱动。
 *
 * 阶段时长（timeline.ts）：enter 380 → ui-in 180（UI 淡入）→ hold（等确认）→ transit 360 → … → leave 420。
 * 只有 hold 能点确认；transit 到点直接切下一步（ui-in）；leave 到点 emit done。
 */
import { normalizeFlowStep } from '../flashies/flashies-steps'
import { createSharedThreeStage } from './shared-stage'
import { createThreeUI } from './ui'
import { F3_ENTER_MS, F3_UI_FADE_MS, F3_TRANSIT_MS, F3_LEAVE_MS } from './timeline'

let uidSeq = 0
const ENTER_MS = F3_ENTER_MS
const UI_FADE_MS = F3_UI_FADE_MS
const TRANSIT_MS = F3_TRANSIT_MS
const LEAVE_MS = F3_LEAVE_MS
const FALLBACK_RGB = [89, 212, 181]

/** '#RGB' / '#RRGGBB' → [r,g,b]；解析失败返回 null（调用方用 FALLBACK_RGB 兜底） */
function parseHexRgb(hex) {
  const s = String(hex == null ? '' : hex).trim().replace('#', '')
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function cssRgb(rgb, alpha) {
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`
}
/** 与 XR 同一套底色 tween：把 a→b 的 sRGB 分量线性混合，返回 CSS rgba（alpha 默认 1） */
function mixCss(a, b, t, alpha = 1) {
  const A = parseHexRgb(a) || FALLBACK_RGB
  const B = parseHexRgb(b) || FALLBACK_RGB
  return cssRgb([
    Math.round(A[0] + (B[0] - A[0]) * t),
    Math.round(A[1] + (B[1] - A[1]) * t),
    Math.round(A[2] + (B[2] - A[2]) * t),
  ], alpha)
}
/** 背景色缓动：与 shared-stage 的相机同一曲线 t²(3−2t) */
function easeInOut(t) { return t * t * (3 - 2 * t) }

Component({
  properties: { show: { type: Boolean, value: false }, steps: { type: Array, value: [] }, width: { type: Number, value: 0 }, height: { type: Number, value: 0 } },
  data: { uid: '', index: 0, total: 0, activeTitle: '', activeContent: '', confirmText: '', bg: '#59D4B5', bgLightOpacity: 0, fg: '#000', uiOpacity: 1, top: 48 },
  lifetimes: {
    created() { this.setData({ uid: 'x' + ++uidSeq }); this._alive = true },
    attached() {
      const wi = wx.getWindowInfo?.() || {}
      // 全屏画框用 CSS 尺寸（windowWidth/windowHeight）+ pixelRatio；旧 XR 的 width/height props 是物理像素，不能直接当 CSS 像素用
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = Math.max(1, Number(wi.pixelRatio) || 2)
      // wx:if 新挂载且 show=true 时，observer 可能不触发；attached 也要启动一次
      this.startFlow()
    },
    detached() { this._alive = false; this.dispose(); if (this.data.show) this.triggerEvent('interrupt') },
  },
  observers: {
    'show, steps'(show) {
      if (show) this.startFlow()
      else { this._phase = undefined; this.dispose() }
    },
  },
  methods: {
    /** 第 i 步主题底色；i 越界返回 null（transit 最后一步没有 nextBg，leave 会淡到透明） */
    bgOf(i) {
      const steps = this.data.steps || []
      const s = steps[i]
      if (!s) return null
      return (normalizeFlowStep(s, i).theme || {}).bg || '#59D4B5'
    },
    /** 把当前阶段同步给共享舞台（仅在阶段切换时调用，不是每帧） */
    syncStage(i, phase, start) {
      if (!this._stage) return
      this._stage.setStep(i, phase, start)
    },
    /**
     * 底色由外层 view 的 background 画在两张透明 canvas 下面（见 shared-stage 的层级陷阱注释）；
     * `light` 是 XR 同款整屏 bglight 光层的 opacity —— 与底色 alpha 同步（enter 透明→1、transit 保持 1、leave 1→透明），
     * 对应 XR `writeBackground` 里把 clearColor 的 alpha 同时写进 bglight 材质的 u_baseColorFactor.a。
     * 两个值都没变就不 setData。
     */
    setBgCss(css, light) {
      const la = Math.round(Math.min(1, Math.max(0, light == null ? 1 : light)) * 1000) / 1000
      if (css === this._bgCss && la === this._bgLight) return
      this._bgCss = css
      this._bgLight = la
      this.setData({ bg: css, bgLightOpacity: la })
    },
    startFlow() {
      if (!this._alive || !this.data.show || !this._width || this._phase) return
      // ui-kit 的打开按钮在页面底部；直接用当前滚动位置挂全屏 canvas 会得到整屏空白，先归零再启动
      try { wx.pageScrollTo({ scrollTop: 0, duration: 0 }) } catch (e) { /* ignore */ }
      const steps = this.data.steps || []
      if (!steps.length) return
      this._done = false
      this._tries = 0
      this.setData({ total: steps.length, index: 0 })
      this.showStep(0, 'enter', Date.now())
    },
    showStep(i, phase, start) {
      const steps = this.data.steps || []
      if (!steps.length) return
      const v = normalizeFlowStep(steps[i], i)
      this._view = v
      const bgHex = v.theme.bg || '#59D4B5'
      // enter 从透明淡入主题色；其余阶段直接是完整主题色（transit 的颜色由 tickPhase 逐帧 tween）
      const bgCss = (phase || 'hold') === 'enter' ? cssRgb(parseHexRgb(bgHex) || FALLBACK_RGB, 0) : bgHex
      const bgLight = (phase || 'hold') === 'enter' ? 0 : 1
      this._bgCss = bgCss
      this._bgLight = bgLight
      this.setData({ index: i, activeTitle: v.title, activeContent: v.content, confirmText: v.confirmText || '我知道了', bg: bgCss, bgLightOpacity: bgLight, fg: v.theme.fg || '#000' })
      this._phase = phase || 'hold'; this._phaseStart = start || Date.now()
      if (this._stage) this.syncStage(i, this._phase, this._phaseStart)
      else setTimeout(() => this.mountScene(), 0)
      this.ensureUi()
      if (this._ui) this._ui.setOpacity(phase === 'hold' ? 1 : 0)
    },
    ensureUi() {
      if (this._ui) { if (this._view) this._ui.setStep(this._view, this.data.index, this.data.total, this._width, this._height); return }
      const q = this.createSelectorQuery()
      q.select('#f3ui-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        const n = res && res[0] && res[0].node
        if (!n) return
        if (typeof n.addEventListener !== 'function') n.addEventListener = () => {}
        if (typeof n.removeEventListener !== 'function') n.removeEventListener = () => {}
        let gl = null; try { gl = n.getContext('webgl') } catch (e) {}
        if (!gl) return
        try {
          this._ui = createThreeUI(n, gl, this._width, this._height, this._dpr)
          this._ui.setStep(this._view, this.data.index, this.data.total, this._width, this._height)
          this._ui.setOpacity(this._phase === 'hold' ? 1 : 0)
        } catch (e) { console.warn('[flashies-three] ui', e) }
      })
    },
    dispose() {
      if (this._timer) { clearTimeout(this._timer); this._timer = null }
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      try { this._stage?.dispose?.() } catch (e) {}
      try { this._ui?.dispose?.() } catch (e) {}
      this._stage = null; this._ui = null; this._mounting = false
    },
    /**
     * 只创建一次共享舞台（整个流程同一 Scene / 相机 / renderer / canvas）。
     * 切换步骤不再重建 renderer、也不再动 canvas 的 CSS：镜头与图标位移全部由真实 3D 相机完成。
     */
    mountScene() {
      if (!this._alive || !this.data.show || this._stage || this._mounting) return
      this._mounting = true
      const tries = this._tries || 0
      const q = this.createSelectorQuery()
      q.select('#f3c-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        this._mounting = false
        if (!this._alive || !this.data.show || this._stage) return
        const info = res && res[0]
        if (!info || !info.node) {
          if (tries < 12) { this._tries = tries + 1; setTimeout(() => this.mountScene(), 80) }
          return
        }
        this._tries = 0
        const canvas = info.node
        const w = this._width, h = this._height, dpr = this._dpr
        try { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) } catch (e) {}
        let gl = null; try { gl = canvas.getContext('webgl') } catch (e) {}
        if (!gl) return
        // WeChat canvas nodes have no DOM event listeners; Three.WebGLRenderer references them, so polyfill like the old stage.
        if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {}
        if (typeof canvas.removeEventListener !== 'function') canvas.removeEventListener = () => {}
        const steps = this.data.steps || []
        // 每个槽位按 steps[i].scene 建模型（与 XR 的 iconModels 槽位口径一致）；缺省槽位按 cookie/trophy/flame 补齐
        const stepScenes = [0, 1, 2].map((k) => String((steps[k] && steps[k].scene) || ''))
        try {
          const stage = createSharedThreeStage(canvas, gl, w, h, dpr, stepScenes)
          this._stage = stage
          // 舞台创建（模型/环境贴图）耗时后才开始 enter 运镜：以挂载成功这一刻作为 enter 的起点，
          // 否则 380ms 的入场会被挂载耗时吃掉一大截（XR 也是场景 ready 后才开始 onTick）。
          const mountNow = Date.now()
          if (this._phase === 'enter') this._phaseStart = mountNow
          this.syncStage(this.data.index, this._phase, this._phaseStart)
          if (this._raf) { clearInterval(this._raf); this._raf = null }
          this._raf = setInterval(() => {
            const now = Date.now()
            try { this.tickPhase(now) } catch (e) { /* 阶段推进失败不阻塞渲染 */ }
            try { this._stage?.renderAt(now) } catch (e) { /* 单帧异常不中断循环 */ }
          }, 16)
          try { stage.renderAt(mountNow) } catch (e) {}
        } catch (e) { console.warn('[flashies-three] stage', e) }
      })
    },
    onCanvasTouch(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0])
      if (t && this._ui && this._ui.hit(t.clientX, t.clientY)) this.onConfirm()
    },
    onConfirm() {
      if (this._phase !== 'hold') return
      const steps = this.data.steps || []
      const i = this.data.index
      const last = i >= steps.length - 1
      const v = normalizeFlowStep(steps[i], i)
      this.triggerEvent('confirm', { key: v.key, index: i, last })
      this._phase = last ? 'leave' : 'transit'; this._phaseStart = Date.now()
      this.syncStage(i, this._phase, this._phaseStart)
    },
    tickPhase(now) {
      const elapsed = now - this._phaseStart
      if (this._phase === 'enter') {
        const e = easeInOut(Math.min(1, elapsed / ENTER_MS))
        this.setBgCss(cssRgb(parseHexRgb(this.bgOf(this.data.index)) || FALLBACK_RGB, e), e)
        if (elapsed >= ENTER_MS) {
          this._phase = 'ui-in'; this._phaseStart = now
          this._ui?.setOpacity(0)
          this.setBgCss(this.bgOf(this.data.index) || '#59D4B5', 1)
          this.syncStage(this.data.index, 'ui-in', now)
        }
      } else if (this._phase === 'ui-in') {
        const e = Math.min(1, elapsed / UI_FADE_MS); this._ui?.setOpacity(e)
        if (e >= 1) {
          this._phase = 'hold'; this._phaseStart = now
          this.syncStage(this.data.index, 'hold', now)
        }
      } else if (this._phase === 'transit') {
        const e = Math.min(1, elapsed / TRANSIT_MS)
        const i = this.data.index
        this.setBgCss(mixCss(this.bgOf(i), this.bgOf(i + 1), easeInOut(e)), 1)
        this._ui?.setOpacity(Math.max(0, 1 - elapsed / UI_FADE_MS))
        if (e >= 1) { const next = this.data.index + 1; this.showStep(next, 'ui-in', now) }
      } else if (this._phase === 'leave') {
        const e = Math.min(1, elapsed / LEAVE_MS)
        this.setBgCss(cssRgb(parseHexRgb(this.bgOf(this.data.index)) || FALLBACK_RGB, 1 - easeInOut(e)), 1 - easeInOut(e))
        this._ui?.setOpacity(Math.max(0, 1 - elapsed / UI_FADE_MS))
        if (e >= 1 && !this._done) { this._done = true; this.triggerEvent('done') }
      }
    },
  },
})
