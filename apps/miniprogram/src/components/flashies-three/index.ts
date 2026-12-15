// @ts-nocheck
/**
 * flashies-three —— 全屏 Three.js 闪屏（共享 Scene 真 3D 舞台 + 全屏 HUD canvas）。
 *
 * ⭐ 对外 API（命令式；组件不持有 steps[] / index / next / 总步数）：
 *
 *   const f = this.selectComponent('#flashies')
 *   f.show(view)       // 入场 enter(380ms) → ui-in(180ms) → hold（等动作）
 *   f.translate(view)  // 相机 transit(360ms) → 新一屏 ui-in → hold
 *   f.hide()           // 离场 leave(420ms) → done
 *
 *   bind:clicked="onClicked"   // detail { actionKey }：点一次后按钮立刻 disabled+loading，
 *                              //   锁住重复点击，等父级调用 translate(view) 或 hide() 才继续
 *   bind:failed="onFailed"     // detail { stage, error }；stage = show / translate / scene / mount
 *   bind:done="onDone"         // hide() 的离场动画播完（也兼容旧 steps 流程最后一屏）
 *   bind:interrupt="..."       // 组件在显示中被销毁（detached）时通知父级
 *
 * view 形状见 view.ts（cursor 必填字符串、原样显示，组件不推算总步数；缺 cursor → failed）。
 * 页面流程由父级自己决定：clicked 里按 actionKey 选下一屏 → translate(nextView)；到最后一屏 → hide()。
 *
 * 音效：属于 scene 的入场动画时钟（sounds.ts），不通过 view 传 sound：
 *   cookie 220ms cookie-land.wav / trophy 0ms trophy.wav / flame 0ms match.wav，每个 cue 只响一次。
 *   show 的时钟起点 = enter 开始；translate 的时钟起点 = transit 开始。
 *
 * 结构：
 *   · #f3c 全屏 WebGL canvas：shared-stage.ts 里一个 Scene + 一台 PerspectiveCamera，
 *     按 view.scene 的模型做 enter / transit / leave 真 3D 运镜；canvas 透明，主题底色由外层 view 提供并逐帧 tween；
 *     XR 同款整屏 bglight 径向浅色光层（flashies-bglight.png）垫在两张原生 canvas 下面，opacity 跟底色 alpha 同步。
 *   · #f3ui 全屏透明 HUD canvas：ui.ts 的 CanvasTexture 步骤条（cursor 文本）/ 标题 / 正文 / 多 action 按钮 / tip。
 *   · 本文件是流程状态机与时钟：阶段切换时把 show/translate/settle/hide 交给 shared-stage，每帧用同一个 Date.now() 调 renderAt。
 *
 * 阶段时长（timeline.ts）：enter 380 → ui-in 180（UI 淡入）→ hold（等确认）→ transit 360 → … → leave 420。
 * 只有 hold 能点；按住 await-command：点击后进入 hold+busy（loading），直到父级 translate/hide。
 *
 * ── 旧 steps API adapter（只用于尚未迁移的页面 / ui-kit demo）──────────────────
 *   保留 props `show` + `steps`：观察 show=true → normalizeLegacySteps 转成 view 序列 → 内部走同一套
 *   show/translate/hide；点按钮时 emit 旧 `confirm { key, index, last }` 并**自动**切下一步 / 最后一屏离场
 *   （与迁移前行为一致），最后 emit `done`。新页面不要再用这两个 prop，改用方法 + clicked/failed。
 *   迁移完成后这段 adapter 可整体删除。
 */
import { playSound } from '../../lib/audio/play'
import { createSharedThreeStage } from './shared-stage'
import { createThreeUI } from './ui'
import { createSceneSoundTimeline } from './sounds'
import { normalizeLegacySteps, normalizeView } from './view'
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
  properties: {
    /** ⚠️ 旧 steps API adapter 专用：父级控制显隐；新 API 请直接调 show()/hide()，不要传 show/steps */
    show: { type: Boolean, value: false },
    /** ⚠️ 旧 steps API adapter 专用：FlowStep[]；新 API 没有 steps 数组 */
    steps: { type: Array, value: [] },
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },
  data: {
    uid: '',
    /** 根 view 的 wx:if（新 API 的 show()/hide() 与旧 adapter 都只改它） */
    open: false,
    bg: '#59D4B5',
    bgLightOpacity: 0,
    fg: '#000',
    cursor: '',
    title: '',
    desc: '',
    busy: false,
    loadingKey: '',
  },
  lifetimes: {
    created() {
      this.setData({ uid: 'x' + ++uidSeq })
      this._alive = true
      this._phase = 'idle'
      this._busy = false
      this._loadingKey = null
      this._view = null
      this._nextView = null
      this._pendingView = null
      this._pendingHide = false
      this._legacy = null
      this._legacyActive = false
      this._done = false
      this._openToken = 0
      this._stage = null
      this._ui = null
      this._mounting = false
      this._tries = 0
      this._uiTries = 0
      this._uiAlpha = 0
      this._bgCss = null
      this._bgLight = null
      this._sound = createSceneSoundTimeline((src) => { try { playSound(src) } catch (e) { /* 音效失败不影响流程 */ } })
      // 先给默认尺寸：show() 可能在 attached 前被调用（选择器查询失败会重试，attached 再刷新尺寸）
      const wi = (typeof wx !== 'undefined' && wx.getWindowInfo ? wx.getWindowInfo() : null) || {}
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = Math.max(1, Number(wi.pixelRatio) || 2)
    },
    attached() {
      const wi = wx.getWindowInfo?.() || {}
      // 全屏画框用 CSS 尺寸（windowWidth/windowHeight）+ pixelRatio；旧 XR 的 width/height props 是物理像素，不能直接当 CSS 像素用
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = Math.max(1, Number(wi.pixelRatio) || 2)
      // wx:if 新挂载且旧 show=true 时，observer 可能不触发；attached 也要启动一次旧 adapter
      if (this.data.show) this._startLegacyFlow()
    },
    detached() {
      const wasOpen = this._isOpen() || !!this.data.open
      this._alive = false
      this._openToken = (this._openToken || 0) + 1
      this._phase = 'idle'
      this._view = null
      this._nextView = null
      this._pendingView = null
      this._pendingHide = false
      this._busy = false
      this._loadingKey = null
      this._legacy = null
      this._legacyActive = false
      this._closeRuntime()
      if (wasOpen) { try { this.triggerEvent('interrupt') } catch (e) { /* ignore */ } }
    },
  },
  observers: {
    'show, steps'(show) {
      if (show) this._startLegacyFlow()
      else this._stopLegacyFlow()
    },
  },
  methods: {
    // ───────────────────────────── 公开命令式 API ─────────────────────────────

    /**
     * 显示一屏：正常入场（enter → ui-in → hold）。
     * view 每次必传 cursor 字符串；缺 cursor / 未知 scene → failed 事件，不打开。
     * 若当前已在显示：先完全关掉（销毁 canvas 节点）再重新入场，保证是新一次流程。
     * @returns boolean 是否受理
     */
    show(view) {
      const parsed = normalizeView(view)
      if (!parsed.ok) {
        this._emitFailed(parsed.problem === 'scene' ? 'scene' : 'show', parsed.error)
        return false
      }
      if (!this._alive) return false
      this._legacy = null
      this._legacyActive = false
      this._pendingView = null
      this._pendingHide = false
      const active = this._phase !== 'idle' || !!this.data.open
      if (active) {
        const token = ++this._openToken
        this._closeNow(() => {
          if (this._alive && token === this._openToken) this._openWith(parsed.view)
        })
      } else {
        this._openToken = (this._openToken || 0) + 1
        this._openWith(parsed.view)
      }
      return true
    },

    /**
     * 换到下一屏（父级在 clicked 里调用）：相机 transit → 新一屏 ui-in → hold。
     * view 必传 cursor；缺 cursor → failed。
     * 若当前还在 enter / ui-in / transit：先记下，等进入 hold 再执行（不硬跳相机）；
     * 若当前没在显示或正在离场：failed（translate 之前必须先 show）。
     * @returns boolean 是否受理
     */
    translate(view) {
      const parsed = normalizeView(view)
      if (!parsed.ok) {
        this._emitFailed(parsed.problem === 'scene' ? 'scene' : 'translate', parsed.error)
        return false
      }
      if (!this._alive || !this._isOpen() || this._phase === 'leave' || this._phase === 'idle') {
        this._emitFailed('translate', '当前没有正在显示的流程：先 show(view) 再 translate(view)')
        return false
      }
      this._pendingView = parsed.view
      this._pendingHide = false
      this._drainPending(Date.now())
      return true
    },

    /**
     * 离场：leave(420ms) 播完 → 释放舞台 / HUD / 音效 → open=false → done。
     * 在 hold 调立即离场；在 enter/ui-in/transit 调会等本次入场/转场走完再离场（不硬跳相机）。
     * @returns boolean 是否受理
     */
    hide() {
      if (!this._alive || !this._isOpen() || this._phase === 'idle') return false
      if (this._phase === 'leave') return true
      if (this._phase === 'hold') {
        this._pendingView = null
        this._pendingHide = false
        this._startLeave()
        return true
      }
      this._pendingView = null
      this._pendingHide = true
      return true
    },

    /** 只读状态（自动化 / 单测核对用；不是页面流程 API） */
    debugState() {
      return {
        open: this._isOpen(),
        phase: this._phase || 'idle',
        busy: !!this._busy,
        loadingKey: this._loadingKey || '',
        cursor: this._view ? this._view.cursor : '',
        title: this._view ? this._view.title : '',
        scene: this._view ? this._view.scene : '',
        actions: this._view ? this._view.actions.map((a) => a.key) : [],
        legacy: !!this._legacyActive,
        stage: this._stage ? this._stage.debug() : null,
        ui: this._ui && this._ui.hudState ? this._ui.hudState() : null,
        sound: this._sound ? this._sound.debug() : null,
      }
    },

    // ───────────────────────────── 事件 / 状态机内部 ─────────────────────────────

    _emitFailed(stage, error) {
      try { this.triggerEvent('failed', { stage: String(stage), error: String(error) }) } catch (e) { /* ignore */ }
    },
    _isOpen() {
      return !!this.data.open && this._phase !== 'idle'
    },
    /** 只创建一次共享舞台（整个流程同一 Scene / 相机 / renderer / canvas） */
    _openWith(view) {
      if (!this._alive) return
      this._closeRuntime()
      this._view = view
      this._nextView = null
      this._busy = false
      this._loadingKey = null
      this._pendingView = null
      this._pendingHide = false
      this._done = false
      this._phase = 'enter'
      this._phaseStart = Date.now()
      this._bgCss = null
      this._bgLight = null
      this._uiAlpha = 0
      this._tries = 0
      this._uiTries = 0
      this._mounting = false
      /**
       * ⚠️ 不要在这里 `wx.pageScrollTo`：全屏 canvas 用 fixed 挂载，与页面滚动位置无关；
       *    真实业务页会因此被滚回顶部（"回首页"）。ui-kit 底部打开空白由 ui-kit.onOpenFlashies 自己归零。
       */
      const bgHex = view.theme.bg || '#59D4B5'
      const bgCss = cssRgb(parseHexRgb(bgHex) || FALLBACK_RGB, 0)
      this._bgCss = bgCss
      this._bgLight = 0
      this.setData({
        open: true,
        cursor: view.cursor,
        title: view.title,
        desc: view.desc,
        fg: view.theme.fg || '#000',
        bg: bgCss,
        bgLightOpacity: 0,
        busy: false,
        loadingKey: '',
      }, () => {
        if (!this._alive || !this._isOpen()) return
        this._ensureUi()
        this._mountScene()
      })
    },
    /** 立刻关掉（不等待任何动画）：释放运行态 + open=false；可选回调在视图卸载后触发 */
    _closeNow(cb) {
      this._phase = 'idle'
      this._view = null
      this._nextView = null
      this._pendingView = null
      this._pendingHide = false
      this._busy = false
      this._loadingKey = null
      this._done = false
      this._closeRuntime()
      this._legacy = null
      this._legacyActive = false
      this.setData({ open: false, busy: false, loadingKey: '' }, () => {
        if (typeof cb === 'function') setTimeout(cb, 30)
      })
    },
    _closeRuntime() {
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      if (this._stageRetry) { clearTimeout(this._stageRetry); this._stageRetry = null }
      if (this._uiRetry) { clearTimeout(this._uiRetry); this._uiRetry = null }
      try { this._stage?.dispose?.() } catch (e) { /* best-effort */ }
      try { this._ui?.dispose?.() } catch (e) { /* best-effort */ }
      this._stage = null
      this._ui = null
      this._mounting = false
      try { this._sound?.reset?.() } catch (e) { /* best-effort */ }
    },
    /** 兼容旧调用：外部显式销毁 */
    dispose() {
      this._closeRuntime()
    },

    setBgCss(css, light) {
      const la = Math.round(Math.min(1, Math.max(0, light == null ? 1 : light)) * 1000) / 1000
      if (css === this._bgCss && la === this._bgLight) return
      this._bgCss = css
      this._bgLight = la
      this.setData({ bg: css, bgLightOpacity: la })
    },

    _ensureUi() {
      if (this._ui || !this._isOpen()) return
      const q = this.createSelectorQuery()
      q.select('#f3ui-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        if (!this._alive || !this._isOpen() || this._ui) return
        const n = res && res[0] && res[0].node
        if (!n) {
          const tries = this._uiTries || 0
          if (tries < 12) { this._uiTries = tries + 1; this._uiRetry = setTimeout(() => this._ensureUi(), 80) }
          else this._emitFailed('mount', '找不到 HUD canvas 节点')
          return
        }
        this._uiTries = 0
        if (typeof n.addEventListener !== 'function') n.addEventListener = () => {}
        if (typeof n.removeEventListener !== 'function') n.removeEventListener = () => {}
        let gl = null; try { gl = n.getContext('webgl') } catch (e) { /* ignore */ }
        if (!gl) { this._emitFailed('mount', 'HUD canvas 无法获取 WebGL 上下文'); return }
        try {
          this._ui = createThreeUI(n, gl, this._width, this._height, this._dpr)
          this._ui.setView(this._view, this._width, this._height)
          this._ui.setBusy(this._busy, this._loadingKey)
          this._ui.setOpacity(this._uiAlpha)
        } catch (e) {
          this._ui = null
          this._emitFailed('mount', 'HUD 初始化失败：' + (e && e.message ? e.message : e))
        }
      })
    },

    _mountScene() {
      if (!this._isOpen() || this._stage || this._mounting) return
      this._mounting = true
      const tries = this._tries || 0
      const q = this.createSelectorQuery()
      q.select('#f3c-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        this._mounting = false
        if (!this._alive || !this._isOpen() || this._stage) return
        const info = res && res[0]
        if (!info || !info.node) {
          if (tries < 12) { this._tries = tries + 1; this._stageRetry = setTimeout(() => this._mountScene(), 80) }
          else { this._emitFailed('mount', '找不到 3D canvas 节点'); this._closeNow() }
          return
        }
        this._tries = 0
        const canvas = info.node
        const w = this._width, h = this._height, dpr = this._dpr
        try { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) } catch (e) { /* ignore */ }
        let gl = null; try { gl = canvas.getContext('webgl') } catch (e) { /* ignore */ }
        if (!gl) { this._emitFailed('mount', '3D canvas 无法获取 WebGL 上下文'); this._closeNow(); return }
        // WeChat canvas nodes have no DOM event listeners; Three.WebGLRenderer references them, so polyfill like the old stage.
        if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {}
        if (typeof canvas.removeEventListener !== 'function') canvas.removeEventListener = () => {}
        let stage = null
        try {
          stage = createSharedThreeStage(canvas, gl, w, h, dpr)
          if (!this._alive || !this._isOpen() || !this._view) { try { stage.dispose() } catch (e) { /* ignore */ } return }
          this._stage = stage
          const view = this._view
          // 建第一屏模型耗时不计入 enter：stage.show 以建完模型后的 Date.now() 作为 enter 起点
          const startAt = stage.show(view)
          this._phase = 'enter'
          this._phaseStart = startAt
          try { this._sound.begin(view.scene, startAt) } catch (e) { /* best-effort */ }
          if (this._raf) { clearInterval(this._raf); this._raf = null }
          this._raf = setInterval(() => {
            const now = Date.now()
            try { this.tickPhase(now) } catch (e) { /* 阶段推进失败不阻塞渲染 */ }
            try { this._ui?.tick?.(now) } catch (e) { /* HUD loading 旋转失败不阻塞 */ }
            try { this._stage?.renderAt(now) } catch (e) { /* 单帧异常不中断循环 */ }
          }, 16)
          try { stage.renderAt(startAt) } catch (e) { /* ignore */ }
        } catch (e) {
          try { this._stage?.dispose?.() } catch (e2) { /* ignore */ }
          this._stage = null
          this._emitFailed('mount', '3D 舞台初始化失败：' + (e && e.message ? e.message : e))
          this._closeNow()
        }
      })
    },

    tickPhase(now) {
      const phase = this._phase
      if (phase === 'idle' || !this._view && phase !== 'leave') return
      const elapsed = now - this._phaseStart
      if (phase === 'enter') {
        const e = easeInOut(Math.min(1, Math.max(0, elapsed / ENTER_MS)))
        this.setBgCss(cssRgb(parseHexRgb(this._view.theme.bg) || FALLBACK_RGB, e), e)
        if (elapsed >= ENTER_MS) {
          this._phase = 'ui-in'
          this._phaseStart = now
          this._uiAlpha = 0
          this._ui?.setOpacity(0)
          this.setBgCss(this._view.theme.bg || '#59D4B5', 1)
          try { this._stage?.settle?.('ui-in', now) } catch (e2) { /* ignore */ }
        }
      } else if (phase === 'ui-in') {
        const e = Math.min(1, Math.max(0, elapsed / UI_FADE_MS))
        this._uiAlpha = e
        this._ui?.setOpacity(e)
        if (e >= 1) {
          this._phase = 'hold'
          this._phaseStart = now
          try { this._stage?.settle?.('hold', now) } catch (e2) { /* ignore */ }
          this._drainPending(now)
        }
      } else if (phase === 'transit') {
        const e = Math.min(1, Math.max(0, elapsed / TRANSIT_MS))
        const from = this._view
        const to = this._nextView
        if (from && to) this.setBgCss(mixCss(from.theme.bg, to.theme.bg, easeInOut(e)), 1)
        this._uiAlpha = Math.max(0, 1 - elapsed / UI_FADE_MS)
        this._ui?.setOpacity(this._uiAlpha)
        if (e >= 1 && to) {
          const next = to
          this._view = next
          this._nextView = null
          this._phase = 'ui-in'
          this._phaseStart = now
          this._uiAlpha = 0
          this._busy = false
          this._loadingKey = null
          this.setData({
            cursor: next.cursor,
            title: next.title,
            desc: next.desc,
            fg: next.theme.fg,
            bg: next.theme.bg,
            bgLightOpacity: 1,
            busy: false,
            loadingKey: '',
          })
          try { this._stage?.settle?.('ui-in', now) } catch (e2) { /* ignore */ }
          this._ui?.setView(next, this._width, this._height)
          this._ui?.setBusy(false, null)
          this._ui?.setOpacity(0)
          if (this._pendingHide) { this._pendingHide = false; this._startLeave(now) }
        }
      } else if (phase === 'leave') {
        const e = Math.min(1, Math.max(0, elapsed / LEAVE_MS))
        const bg = this._view ? this._view.theme.bg : '#59D4B5'
        this.setBgCss(cssRgb(parseHexRgb(bg) || FALLBACK_RGB, 1 - easeInOut(e)), 1 - easeInOut(e))
        this._uiAlpha = Math.max(0, 1 - elapsed / UI_FADE_MS)
        this._ui?.setOpacity(this._uiAlpha)
        if (e >= 1 && !this._done) {
          this._done = true
          this._finishLeave()
        }
      }
      // 场景音效跟着该 scene 的入场动画时钟（每个 cue 仅一次）
      try { this._sound?.tick(now) } catch (e) { /* ignore */ }
    },

    _drainPending(now) {
      if (this._phase !== 'hold') return
      if (this._pendingHide) { this._pendingHide = false; this._startLeave(now); return }
      if (this._pendingView) {
        const next = this._pendingView
        this._pendingView = null
        this._startTransit(next)
      }
    },

    _startTransit(next) {
      if (this._phase !== 'hold') { this._pendingView = next; return false }
      const now = Date.now()
      this._busy = false
      this._loadingKey = null
      this._pendingHide = false
      this._nextView = next
      this._phase = 'transit'
      this._phaseStart = now
      this.setData({ busy: false, loadingKey: '' })
      this._ui?.setBusy(false, null)
      try {
        const startAt = this._stage ? this._stage.translate(next) : now
        this._phaseStart = startAt > 0 ? startAt : now
      } catch (e) {
        this._emitFailed('render', '转场启动失败：' + (e && e.message ? e.message : e))
      }
      try { this._sound.begin(next.scene, this._phaseStart) } catch (e) { /* ignore */ }
      return true
    },

    _startLeave(now) {
      if (this._phase === 'idle') return false
      const at = Number.isFinite(Number(now)) ? Number(now) : Date.now()
      this._pendingView = null
      this._pendingHide = false
      this._busy = false
      this._loadingKey = null
      this._phase = 'leave'
      this._phaseStart = at
      this.setData({ busy: false, loadingKey: '' })
      this._ui?.setBusy(false, null)
      try {
        const startAt = this._stage ? this._stage.hide() : at
        this._phaseStart = startAt > 0 ? startAt : at
      } catch (e) { /* ignore */ }
      try { this._sound.reset() } catch (e) { /* ignore */ }
      return true
    },

    _finishLeave() {
      this._phase = 'idle'
      this._view = null
      this._nextView = null
      this._pendingView = null
      this._pendingHide = false
      this._busy = false
      this._loadingKey = null
      this._closeRuntime()
      this._legacy = null
      this._legacyActive = false
      this.setData({ open: false, busy: false, loadingKey: '' })
      try { this.triggerEvent('done') } catch (e) { /* ignore */ }
    },

    // ───────────────────────────── 触摸 / 点击 ─────────────────────────────

    onCanvasTouch(e) {
      if (!this._alive || !this._isOpen() || this._phase !== 'hold' || this._busy || !this._ui) return
      const t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0])
      if (!t) return
      const key = this._ui.hitAction(Number(t.clientX), Number(t.clientY))
      if (!key) return
      this._handleAction(key)
    },

    _handleAction(actionKey) {
      if (this._phase !== 'hold' || this._busy || !this._view) return
      const view = this._view
      const action = view.actions.find((a) => a.key === actionKey)
      if (!action) return
      // 旧 steps adapter：行为与迁移前一致 —— emit confirm 后组件立刻自动切下一步 / 最后一步离场
      if (this._legacyActive && this._legacy) {
        const i = this._legacy.index
        const last = i >= this._legacy.total - 1
        try { this.triggerEvent('confirm', { key: actionKey, index: i, last }) } catch (e) { /* ignore */ }
        this._legacy.index = i + 1
        if (last) this._startLeave()
        else {
          const next = this._legacy.views[i + 1]
          if (next) this._startTransit(next)
          else this._startLeave()
        }
        return
      }
      // 新 API：先锁按钮立刻 disabled+loading，再只通知 actionKey；等父级 translate(view) 或 hide()
      this._busy = true
      this._loadingKey = actionKey
      this.setData({ busy: true, loadingKey: actionKey })
      this._ui?.setBusy(true, actionKey)
      try { this.triggerEvent('clicked', { actionKey }) } catch (e) { /* ignore */ }
    },

    // ───────────────────────────── 旧 steps API adapter ─────────────────────────────

    _startLegacyFlow() {
      if (!this._alive || this._legacyActive) return
      if (this._phase !== 'idle' || this.data.open) return // 新 API 正在显示，不被旧 prop 抢
      const { views } = normalizeLegacySteps(this.data.steps)
      if (!views.length) return
      this._legacy = { views, index: 0, total: views.length }
      this._legacyActive = true
      this._openWith(views[0])
    },

    _stopLegacyFlow() {
      this._legacy = null
      this._legacyActive = false
      this._openToken = (this._openToken || 0) + 1
      if (this._phase !== 'idle' || this.data.open) this._closeNow()
    },
  },
})
