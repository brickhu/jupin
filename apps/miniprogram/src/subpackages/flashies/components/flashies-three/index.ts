// @ts-nocheck
/**
 * flashies-three —— 全屏 Three.js 闪屏（共享 Scene 真 3D 舞台 + 全屏 HUD canvas）。
 *
 * ⭐ 对外 API（命令式；组件不持有 steps[] / index / next / 总步数）：
 *
 *   const f = this.selectComponent('#flashies-flow')
 *   f.show(view)       // 入场 enter(380ms) → ui-in(180ms) → hold（等动作）
 *   f.translate(view)  // 相机 transit(360ms) → 新一屏 ui-in → hold
 *   f.hide()           // 离场 leave(420ms) → done
 *
 *   bind:clicked="onClicked"   // detail { actionKey }：点一次后按钮立刻 disabled+loading，
 *                              //   锁住重复点击，等父级调用 translate(view) 或 hide() 才继续
 *   bind:failed="onFailed"     // detail { stage, error }；stage = show / translate / scene / mount
 *   bind:done="onDone"         // hide() 的离场动画播完
 *   bind:interrupt="..."       // 组件在显示中被销毁（detached）时通知父级
 *
 * view 形状见 view.ts（cursor 必填字符串、原样显示，组件不推算总步数；缺 cursor → failed）。
 * 页面流程由父级自己决定：clicked 里按 actionKey 选下一屏 → translate(nextView)；到最后一屏 → hide()。
 *
 * 音效：属于 scene 的入场动画时钟（sounds.ts），不通过 view 传 sound：
 *   cookie 220ms cookie-land.mp3 / trophy 0ms trophy.mp3 / flame 0ms match.mp3，每个 cue 只响一次。
 *   show 的时钟起点 = enter 开始；translate 的时钟起点 = transit 开始。
 *
 * 结构（全屏只有一张可见 webgl canvas #f3c；同一台 WebGLRenderer 分三层画，顺序见 shared-stage.f3RenderLayers）：
 *   · 背景层（backdrop.ts）：主题底色 + bglight 径向浅色光层（flashies-bglight.png）—— WebGL screen-space
 *     全屏 pass，**先于 3D**。enter 0→1 / leave 1→0 的底色淡入淡出、transit 两色 crossfade 都由 backdrop 输出；
 *     不再靠外层 view 的 CSS background / <image> 透出（真机 getContext('webgl') 默认不透明黑底）。
 *     _mountScene 里 getContext 显式 `{ alpha: true, premultipliedAlpha: true }`；若设备仍不给 alpha 画布，
 *     降级为 backdrop 不透明 + 外层 view `opacity:{{viewOpacity}}` 淡入淡出（绝不黑底）。
 *   · 3D 舞台（shared-stage.ts）：一个 Scene + 一台 PerspectiveCamera + 模型池，按 view.scene 做 enter/transit/leave 运镜；
 *   · HUD（ui.ts）：离屏 2D 画布画步骤条（cursor 文本）/ 标题 / 正文 / 多 action 按钮 / tip → CanvasTexture 全屏 plane，
 *     由**同一台 WebGLRenderer** 在 3D 之后 clearDepth 再画（正交 overlay pass）。不再有第二张可见 canvas / 第二个 WebGL 上下文。
 *   · 本文件是流程状态机与时钟：阶段切换时把 show/translate/settle/hide 交给 shared-stage，每帧用同一个 Date.now() 调 renderAt；
 *     setBgCss() 每拍把底色 rgb / alpha / bglight 交给 stage.setBackdrop（uniform，不重传纹理）。
 *
 * 阶段时长（timeline.ts）：enter 380 → ui-in 180（UI 淡入）→ hold（等确认）→ transit 360 → … → leave 420。
 * 只有 hold 能点；按住 await-command：点击后进入 hold+busy（loading），直到父级 translate/hide。
 */
import { playSound } from '../../../../lib/audio/play'
import { preloadWebAudioCues } from '../../../../lib/audio/webaudio'
import { createSharedThreeStage } from './shared-stage'
import { createHudUI } from './ui'
import { HIDE_SOUND_SRC, SCENE_ENTER_SOUNDS, createSceneSoundTimeline } from './sounds'
import { normalizeView } from './view'
import { F3_ENTER_MS, F3_UI_FADE_MS, F3_TRANSIT_MS, F3_LEAVE_MS } from './timeline'
import { COPY } from '../../../../copy/zh-CN'

let uidSeq = 0
const ENTER_MS = F3_ENTER_MS
const UI_FADE_MS = F3_UI_FADE_MS
const TRANSIT_MS = F3_TRANSIT_MS
const LEAVE_MS = F3_LEAVE_MS
const FALLBACK_RGB = [89, 212, 181]
/**
 * 挂载重试：真机 selectorQuery / getContext 可能晚几拍或偶发 null（尤其 A 系列 / 老机型），
 * 不能一次拿不到就判死。25 × 120ms ≈ 3s 找节点 + 拿上下文；UI 与 3D 并行各自重试。
 */
const MOUNT_RETRY_MS = 120
const MOUNT_MAX_TRIES = 25
/** 总挂载看门狗：selectorQuery 回调丢失 / 上下文一直拿不到，也必须在此时限内 failed + 关闭 overlay（不静默留黑层） */
const MOUNT_WATCHDOG_MS = 8000
/** 连续渲染异常达到这个次数 ⇒ 判定舞台不可用（failed + 关闭 overlay），不带着黑 canvas 挂住 */
const RENDER_ERROR_LIMIT = 3

/** 设备像素比封顶 2：真机 3x 屏的 1170×2532 WebGL 画布 + VSM 阴影太重，降一档换稳定 */
function dprOf(wi) {
  return Math.min(2, Math.max(1, Number(wi && wi.pixelRatio) || 2))
}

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
/** CSS 颜色（#hex / rgb() / rgba()）→ { rgb:[0..255], alpha:0..1 }；解析失败兜底 FALLBACK_RGB / 0 */
function parseCssColor(css) {
  const s = String(css == null ? '' : css).trim()
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(s)
  if (m) {
    return {
      rgb: [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3]))],
      alpha: m[4] == null ? 1 : Math.min(1, Math.max(0, Number(m[4]))),
    }
  }
  const hex = parseHexRgb(s)
  if (hex) return { rgb: hex, alpha: 1 }
  return { rgb: FALLBACK_RGB.slice(), alpha: 0 }
}
/** 底色 tween：把 a→b 的 sRGB 分量线性混合，返回 CSS rgba（alpha 默认 1） */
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
  data: {
    uid: '',
    /** 根 view 的 wx:if（show()/hide() 改它；隐藏时卸载 canvas） */
    open: false,
    bg: '#59D4B5',
    bgLightOpacity: 0,
    /** 仅当设备拿不到 alpha WebGL 画布时的降级：enter/leave 用整层 CSS opacity 淡入淡出（见 backdrop.ts 文件头） */
    viewOpacity: 1,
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
      this._done = false
      this._openToken = 0
      this._stage = null
      this._ui = null
      this._mounting = false
      this._tries = 0
      this._mountWatchdog = null
      this._renderErrors = 0
      this._lastError = null
      this._uiAlpha = 0
      this._bgCss = null
      this._bgLight = null
      /** 当前底色（WebGL backdrop 用）：rgb 0..255 + alpha 0..1 */
      this._bgRgb = FALLBACK_RGB.slice()
      this._bgAlpha = 0
      /** gl.getContextAttributes().alpha —— 真机若拿不到透明画布则走 viewOpacity 降级 */
      this._glAlpha = null
      this._sound = createSceneSoundTimeline((src) => { try { playSound(src) } catch (e) { /* 音效失败不影响流程 */ } })
      // 先给默认尺寸：show() 可能在 attached 前被调用（选择器查询失败会重试，attached 再刷新尺寸）
      const wi = (typeof wx !== 'undefined' && wx.getWindowInfo ? wx.getWindowInfo() : null) || {}
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = dprOf(wi)
    },
    attached() {
      const wi = wx.getWindowInfo?.() || {}
      // 全屏画框用 CSS 尺寸（windowWidth/windowHeight）+ pixelRatio（封顶 2 见 dprOf）
      this._width = Number(wi.windowWidth) || 375
      this._height = Number(wi.windowHeight) || 667
      this._dpr = dprOf(wi)
      /**
       * ⭐ 场景音效已在 flashies 分包里（不在主包启动时预热）：组件挂载时立刻预解码，
       *    首次进入场景 / 离场不用等解码，和原先主包启动预热的时机等价。
       */
      try {
        preloadWebAudioCues([
          ...Object.values(SCENE_ENTER_SOUNDS).flat().map((cue) => cue.src),
          HIDE_SOUND_SRC,
        ])
      } catch {
        /* WebAudio 不可用 / 预热失败不影响画面与流程 */
      }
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
      this._closeRuntime()
      if (wasOpen) { try { this.triggerEvent('interrupt') } catch (e) { /* ignore */ } }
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
        /** 换屏参数错 ⇒ 收口：overlay 不能停在 busy/不可点（页面收到 failed 也会收尾） */
        this._emitFailed(parsed.problem === 'scene' ? 'scene' : 'translate', parsed.error)
        this._closeNow()
        return false
      }
      if (!this._alive || !this._isOpen() || this._phase === 'leave' || this._phase === 'idle') {
        this._emitFailed('translate', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.translate)
        this._closeNow()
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
        /** 最近一次 failed 的 { stage, error, at }（真机排查 / 自动化核对用；下次 show 复位） */
        lastError: this._lastError || null,
        /** WebGL 背景层现状（底色 rgb / alpha / bglight 是否加载） */
        backdrop: this._stage && this._stage.backdrop ? this._stage.backdrop() : null,
        /** 真机拿到的 WebGL 画布是否带 alpha（false ⇒ 走 viewOpacity 降级，不会黑底） */
        glAlpha: this._glAlpha,
        stage: this._stage ? this._stage.debug() : null,
        ui: this._ui && this._ui.hudState ? this._ui.hudState() : null,
        sound: this._sound ? this._sound.debug() : null,
      }
    },

    // ───────────────────────────── 事件 / 状态机内部 ─────────────────────────────

    _emitFailed(stage, error) {
      const msg = String(error)
      this._lastError = { stage: String(stage), error: msg, at: Date.now() }
      try { console.error('[flashies-three] failed:', stage, msg) } catch (e) { /* ignore */ }
      try { this.triggerEvent('failed', { stage: String(stage), error: msg }) } catch (e) { /* ignore */ }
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
      this._mounting = false
      this._lastError = null
      this._renderErrors = 0
      /**
       * ⚠️ 不要在这里 `wx.pageScrollTo`：首页会被拽回顶部；ui-kit 由 ui-kit.onOpenFlashies 自己归零。
       *    ⚠️ 原生 WebGL canvas 在页面滚到底部时只覆盖半屏 / 空白（已知坑）——
       *    从长页面底部打开的业务页（ui-kit / 生词复习结果页）要自己在 show 前把本页滚回顶部。
       */
      const bgHex = view.theme.bg || '#59D4B5'
      const bgRgb = parseHexRgb(bgHex) || FALLBACK_RGB
      const bgCss = cssRgb(bgRgb, 0)
      this._bgCss = bgCss
      this._bgLight = 0
      this._bgRgb = bgRgb
      this._bgAlpha = 0
      this._startMountWatchdog()
      this.setData({
        open: true,
        cursor: view.cursor,
        title: view.title,
        desc: view.desc,
        fg: view.theme.fg || '#000',
        bg: bgCss,
        bgLightOpacity: 0,
        /** alpha 画布可用时整层始终不透明（底色透明度由 WebGL backdrop 输出）；拿不到 alpha 才用它做淡入淡出 */
        viewOpacity: this._glAlpha === false ? 0 : 1,
        busy: false,
        loadingKey: '',
      }, () => {
        if (!this._alive || !this._isOpen()) return
        /** 只查 #f3c：3D 舞台 + HUD overlay 共用这一张 canvas / 一台 renderer */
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
      this.setData({ open: false, busy: false, loadingKey: '' }, () => {
        if (typeof cb === 'function') setTimeout(cb, 30)
      })
    },
    _closeRuntime() {
      if (this._raf) { clearInterval(this._raf); this._raf = null }
      if (this._stageRetry) { clearTimeout(this._stageRetry); this._stageRetry = null }
      this._clearMountWatchdog()
      this._renderErrors = 0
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
      const parsed = parseCssColor(css)
      this._bgRgb = parsed.rgb
      this._bgAlpha = parsed.alpha
      /**
       * 背景画进 WebGL backdrop（同 canvas，先于 3D）：
       *   · alpha 画布可用 → 传入真实 alpha（enter 0→1 / leave 1→0 由 WebGL 输出透明，透出页面）；view opacity 恒 1；
       *   · 拿不到 alpha 画布（降级）→ backdrop 恒不透明 alpha=1，底色淡入淡出改由外层 view 的 CSS opacity（= 当前 alpha）。
       */
      try {
        this._stage?.setBackdrop?.(parsed.rgb, this._glAlpha === false ? 1 : parsed.alpha, la)
      } catch (e) { /* 背景层异常不影响流程 */ }
      this.setData({
        bg: css,
        bgLightOpacity: la,
        viewOpacity: this._glAlpha === false ? parsed.alpha : 1,
      })
    },

    // ───────────────────────────── 挂载重试 / 看门狗 / 失败收口 ─────────────────────────────

    /** 总挂载看门狗：从 show 开始计时；到 hold 且 HUD 已就绪才算挂载成功 */
    _startMountWatchdog() {
      this._clearMountWatchdog()
      const token = this._openToken
      this._mountWatchdog = setTimeout(() => {
        this._mountWatchdog = null
        if (!this._alive || token !== this._openToken || !this._isOpen()) return
        if (this._phase === 'hold' && this._ui) return
        this._failMount('mount', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.startMountWatchdog + this._mountDiag() + '）')
      }, MOUNT_WATCHDOG_MS)
    },
    _clearMountWatchdog() {
      if (this._mountWatchdog) { clearTimeout(this._mountWatchdog); this._mountWatchdog = null }
    },
    _mountDiag() {
      return 'stage=' + (this._stage ? 'ok' : 'none') + ', ui=' + (this._ui ? 'ok' : 'none') +
        ', phase=' + (this._phase || 'idle') + ', tries=' + (this._tries || 0)
    },

    /**
     * 致命失败统一收口：记录 lastError + 打日志 + 回传 failed + **立刻关 overlay**。
     * 任何 mount / UI / 上下文 / 渲染失败都必须走这里 —— 不能只 emitFailed 把 open:true 留在屏上。
     */
    _failMount(stage, error) {
      this._emitFailed(stage, error)
      this._closeNow()
    },

    _retryStage(error) {
      const tries = this._tries || 0
      if (tries < MOUNT_MAX_TRIES) {
        this._tries = tries + 1
        this._mounting = false
        this._stageRetry = setTimeout(() => this._mountScene(), MOUNT_RETRY_MS)
        return
      }
      this._mounting = false
      this._failMount('mount', error + COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.retryStage + (tries + 1) + COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.retryStage2)
    },

    /** 取 3D canvas 节点 + WebGL 上下文 → 共享 Three 舞台；节点 / 上下文拿不到都重试，最后才失败收口 */
    _mountScene() {
      if (!this._isOpen() || this._stage || this._mounting) return
      this._mounting = true
      const token = this._openToken
      const q = this.createSelectorQuery()
      q.select('#f3c-' + this.data.uid).fields({ node: true, size: true }).exec((res) => {
        this._mounting = false
        if (!this._alive || !this._isOpen() || this._stage || token !== this._openToken) return
        const info = res && res[0]
        if (!info || !info.node) { this._retryStage(COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.mountScene); return }
        const canvas = info.node
        const w = this._width, h = this._height, dpr = this._dpr
        try { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) } catch (e) { /* ignore */ }
        /**
         * ⚠️ 必须显式 { alpha:true, premultipliedAlpha:true }：真机 getContext('webgl') 默认不透明黑底，
         *    外层 view 的 bg / bglight 透不出来（WebGLRenderer 的 alpha:true 对已创建 context 无效）。
         *    官方文档 tip：「WebGL 支持通过 getContext('webgl', { alpha: true }) 获取透明背景的画布」。
         *    背景本身现在由 backdrop pass 画在 canvas 里（见 backdrop.ts），alpha 只用于 enter/leave 透出页面。
         */
        let gl = null; try { gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true }) } catch (e) { /* ignore */ }
        if (!gl) { this._retryStage(COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.mountScene2); return }
        this._tries = 0
        /** 真机是否真的给了 alpha 画布（拿不到 → 走 viewOpacity 降级，绝不再黑底） */
        try {
          const attrs = typeof gl.getContextAttributes === 'function' ? gl.getContextAttributes() : null
          this._glAlpha = !!(attrs && attrs.alpha)
        } catch (e) { this._glAlpha = false }
        /** 拿不到 alpha 画布：立刻把整层 opacity 归 0（从透明开始淡入；否则挂载首帧会闪一下整屏底色） */
        if (this._glAlpha === false) { try { this.setData({ viewOpacity: 0 }) } catch (e) { /* ignore */ } }
        // WeChat canvas nodes have no DOM event listeners; Three.WebGLRenderer references them, so polyfill like the old stage.
        if (typeof canvas.addEventListener !== 'function') canvas.addEventListener = () => {}
        if (typeof canvas.removeEventListener !== 'function') canvas.removeEventListener = () => {}
        let stage = null
        try {
          stage = createSharedThreeStage(canvas, gl, w, h, dpr)
          if (!this._alive || !this._isOpen() || !this._view || token !== this._openToken) { try { stage.dispose() } catch (e) { /* ignore */ } return }
          this._stage = stage
          const view = this._view
          /** 第一帧前把当前底色/alpha/bglight 交给 WebGL backdrop（_openWith 初始化的是 alpha 0 的底色） */
          try {
            this._stage.setBackdrop?.(this._bgRgb, this._glAlpha === false ? 1 : this._bgAlpha, this._bgLight == null ? 0 : this._bgLight)
          } catch (e) { /* ignore */ }
          /** HUD 与 3D 同一台 renderer：离屏 2D → CanvasTexture → 正交 overlay（renderAt 第二参）；失败同样收口 */
          try {
            this._ui = createHudUI(w, h, dpr)
            this._ui.setView(view, w, h)
            this._ui.setBusy(this._busy, this._loadingKey)
            this._ui.setOpacity(this._uiAlpha)
          } catch (e) {
            this._ui = null
            this._failMount('mount', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.mountScene3 + (e && e.message ? e.message : e))
            return
          }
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
            if (!this._stage) return
            let renderErr = null
            /** 同一台 renderer：先 3D，再 clearDepth + 正交 HUD overlay（ui.overlay） */
            try { this._stage.renderAt(now, this._ui ? this._ui.overlay : null) } catch (e) { renderErr = e }
            /** 渲染成功即清零：只把「连续」异常当致命（偶发一帧异常不累计） */
            if (renderErr) this._noteRenderError(renderErr)
            else if (this._renderErrors) this._renderErrors = 0
          }, 16)
          try { stage.renderAt(startAt, this._ui ? this._ui.overlay : null) } catch (e) { this._noteRenderError(e) }
        } catch (e) {
          try { this._stage?.dispose?.() } catch (e2) { /* ignore */ }
          this._stage = null
          this._failMount('mount', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.mountScene4 + (e && e.message ? e.message : e))
        }
      })
    },

    /** 渲染连续抛错 ⇒ 舞台不可用：关 overlay + failed（stage 用 mount，页面按致命处理） */
    _noteRenderError(e) {
      this._renderErrors = (this._renderErrors || 0) + 1
      if (this._renderErrors >= RENDER_ERROR_LIMIT) {
        this._failMount('mount', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.noteRenderError + (e && e.message ? e.message : e))
      }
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
          /** 到 hold 且 HUD 已就绪才算挂载成功；HUD 没来的话看门狗继续兜底 */
          if (this._ui) this._clearMountWatchdog()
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
        this._emitFailed('render', COPY.messages.subpackages.flashiesComponentsFlashiesThreeIndex.startTransit + (e && e.message ? e.message : e))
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
      // 统一「收起」音：所有 scene 共用，只在真正 enter leave（离场运镜开始）时响一次
      try { this._sound.leave() } catch (e) { /* ignore */ }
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
      // 先锁按钮立刻 disabled+loading，再只通知 actionKey；等父级 translate(view) 或 hide()
      this._busy = true
      this._loadingKey = actionKey
      this.setData({ busy: true, loadingKey: actionKey })
      this._ui?.setBusy(true, actionKey)
      try { this.triggerEvent('clicked', { actionKey }) } catch (e) { /* ignore */ }
    },
  },
})
