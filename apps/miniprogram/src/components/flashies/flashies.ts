/**
 * flashies —— 全屏闪屏（XR-FRAME 全画，不含 HTML 叠层）。
 *
 * 一个 xr-scene 里预先挂好动画模型；调用方给 `steps` 序列（同一个 FlowStep 形状），
 * 每一步只有标题 / 文字 / 按钮文案与背景色不同。镜头负责入场 / 换场 / 离场：
 *   · 入场：相机从左上高处斜切俯冲到正面近处（FOV 58→45 收紧）；同时透明 → 背景色 A
 *   · 留在镜头前：模型自己一直绕 Y 转
 *   · 下一步：镜头抬高沿 3D 弧线 + S 摆推远再推近（中段 FOV 拉宽），旧动画 → 新动画；背景色 A → B 并行
 *   · 最后一步确认：镜头升高侧摆远离（FOV 拉宽），背景/物体/UI 回透明，再 emit done
 *
 * 标题 / 文字 / 按钮都在 XR-FRAME 里（xr-text / xr-mesh + 点击轮廓），没有 view。
 * 这是新组件 MVP：只接了 cookie 的 glTF；trophy / flame 资产仍走旧 scene3d-stage。
 */
import { normalizeFlowStep, type FlowStep } from '../flow-modal/flow-modal-steps'

const NEAR_R = 4.2
const FAR_R = 9
const ENTER_MS = 380
const TRANSIT_MS = 480
const LEAVE_MS = 380
const ORBIT_RAD = 1.15
const BASE_FOV = 45
const SPIN_RAD_PER_SEC = 1.05
/** HUD 淡入 / 淡出（开场运镜结束才淡入；离场镜头一开始就同步淡出） */
const UI_FADE_MS = 180
/** HUD 放在相机前方固定距离：文本大小在推镜/换场过程中不变 */
const HUD_DIST = 2.4

type Phase = 'idle' | 'enter' | 'ui-in' | 'hold' | 'transit' | 'leave'

interface Internals {
  scene: any
  ready: boolean
  assetsReady: boolean
  started: boolean
  index: number
  phase: Phase
  startedAt: number
  angle: number
  fromAngle: number
  toAngle: number
  spin: number
  lastTick: number
  buttonBusy: boolean
}

const priv = (ctx: unknown): Internals => {
  const p = ctx as Internals
  if (p.scene === undefined) p.scene = null
  if (p.ready === undefined) p.ready = false
  if (p.assetsReady === undefined) p.assetsReady = false
  if (p.started === undefined) p.started = false
  if (p.index === undefined) p.index = 0
  if (p.phase === undefined) p.phase = 'idle'
  if (p.startedAt === undefined) p.startedAt = 0
  if (p.angle === undefined) p.angle = 0
  if (p.fromAngle === undefined) p.fromAngle = 0
  if (p.toAngle === undefined) p.toAngle = 0
  if (p.spin === undefined) p.spin = 0
  if (p.lastTick === undefined) p.lastTick = 0
  if (p.buttonBusy === undefined) p.buttonBusy = false
  return p
}

/** #RRGGBB → [0..1, 0..1, 0..1, a]（背景由 clearColor 直接写） */
function rgba(hex: string, a: number): [number, number, number, number] {
  const s = String(hex || '').trim().replace('#', '')
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  const n = parseInt(full, 16)
  if (!Number.isFinite(n) || full.length !== 6) return [0, 0, 0, a]
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a]
}

/** 给 xr-text 的 uniforms 用：不带 alpha 的 "r g b 1" */
function rgbString(hex: string): string {
  const c = rgba(hex, 1)
  return c[0].toFixed(4) + ' ' + c[1].toFixed(4) + ' ' + c[2].toFixed(4) + ' 1'
}

function mixColor(a: number[], b: number[], t: number): number[] {
  return a.map((v, i) => v + ((b[i] ?? v) - v) * t)
}

function color3String(c: number[]): string {
  return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0].map((v) => v.toFixed(4)).join(' ')
}

function rgb3String(hex: string): string {
  return color3String(rgba(hex, 1))
}

function easeInOut(t: number): number {
  return t * t * (3 - 2 * t)
}

/** 和 app.wxss 的 page 正常字体一致（XR-FRAME Text 内部把 fontFamily 写死为 Arial） */
const PROJECT_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif"

/**
 * XR-FRAME 内置 Text._updateRenderData 把字体写死成 Arial，中文会落到难看的 fallback。
 * 装上同一段排版逻辑，只把 QueryGlyphs 的 fontFamily 换成 CSS 正常字体栈；字体注册/排版仍用官方 helper。
 */
function installProjectFont(): void {
  const xr: any = (wx as any).getXrFrameSystem?.()
  const Text: any = xr?.Text
  const proto: any = Text?.prototype
  if (!proto || proto.__flashiesProjectFont) return
  try {
    const original = proto._updateRenderData
    if (typeof original !== 'function') return
    proto._updateRenderData = function (data: any) {
      original.call(this, data)
      try {
        if (!this._renderDatas || !this._renderDatas.length || !this._glyphs || !this._glyphs.length) return
        const template = this._renderDatas[0]
        const VBuffer = template.vertexBuffer.constructor
        const IBuffer = template.indexBuffer.constructor
        const floatsPerVertex = template.vertexBuffer._byteSize / Math.max(1, template.vertexNum * 4)
        const glyphs = Text.QueryGlyphs(this.scene, this._value, false, false, data.size, PROJECT_FONT_FAMILY)
        if (!glyphs || !glyphs.length) return
        this._glyphs = glyphs
        const lines: any[] = []
        const textures: any[] = []
        Text.Typesetting(
          glyphs, lines, textures,
          this._width === undefined ? -1 : this._width,
          this._height === undefined ? -1 : this._height,
          this._lineHeight, this._anchor, this._padding, this._vertAlign, this._horzAlign,
        )
        const renderDatas: any[] = []
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          const count = line.length
          if (!count) continue
          const vertexNum = 4 * count
          const indiceNum = 6 * count
          const fv = new Float32Array(vertexNum * floatsPerVertex)
          const iv = new Uint16Array(indiceNum)
          Text.FillRenderData(fv, iv, line)
          renderDatas.push({
            vertexBuffer: new VBuffer(fv, this._getVertexLayout()),
            indexBuffer: new IBuffer(iv, false),
            vertexNum, indiceNum, texture: textures[i],
          })
        }
        this._renderDatas = renderDatas
      } catch (e) { /* 保留原 Arial 结果，不让字体增强打断 text 渲染 */ }
    }
    proto.__flashiesProjectFont = true
  } catch (e) { /* 没有 XR-FRAME 环境时保持原样 */ }
}

Component({
  properties: {
    /** 是否展示；由父级常驻挂载，show 变 false 时清状态 */
    show: { type: Boolean, value: false },
    /** 与 flow-modal 同一套 FlowStep：顺序 = 播放顺序（每项 title/content/theme/confirm/scene） */
    steps: { type: Array, value: [] as FlowStep[] },
    /** XR-FRAME 内部渲染尺寸（像素 = CSS 宽高 × dpr）；和现有 scene3d-stage 的契约一样 */
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },

  data: {
    /** 常驻挂载时，show=false 也必须把 3D 场景内容藏掉（否则饼干的 canvas 会浮在页面上一直转） */
    contentVisible: false,
    /** xr-text 的 value 从空串起步后不会刷新 glyph；不可见时也用空格占位，不用空串 */
    activeTitle: ' ',
    activeContent: ' ',
    confirmText: ' ',
    /** 3 通道 + `uiAlpha` 拼成 uniform 的 rgba */
    titleColor: '0 0 0',
    contentColor: '0 0 0',
    /** 旧 flow-modal：按钮底用 theme.fg、字用 theme.bg */
    buttonColor: '1 1 1',
    buttonBgColor: '0 0 0 1',
    tipColor: '0 0 0',
    stepLabel: ' ',
    uiAlpha: 0,
    /** 底部按钮中心（HUD 局部坐标）；attached 时按安全区向上抬 */
    buttonY: -8.35,
    buttonVisible: false,
  },

  observers: {
    'show, steps'(show: boolean) {
      if (!show) {
        priv(this).phase = 'idle'
        priv(this).started = false
        /** HUD 不走 visible=false（XR 的 xr-text 一旦被父级藏过，重新显示时不刷新 value）；用清文本代替 */
        this.setData({ uiAlpha: 0, buttonVisible: false, contentVisible: false, activeTitle: ' ', activeContent: ' ', confirmText: ' ' })
        this.writeBackground([0, 0, 0, 0])
        return
      }
      this.setData({ contentVisible: true })
      /** xr-text 的 value 对『空 → 非空』的更新不生效；在场景创建前就放进第一步的文案 */
      const initial = (this.data.steps ?? []) as FlowStep[]
      if (initial.length) this.applyStepData(0)
      this.tryStart()
    },
  },

  lifetimes: {
    created() {
      installProjectFont()
    },
    attached() {
      installProjectFont()
      /** 画布底部 5% 先留空，再把按钮上抬一个 safe-area-inset-bottom；HUD 局部 1 单位 = 0.1 世界 / 透视高度约 66px */
      try {
        const info: any = (wx as any).getWindowInfo?.()
        const winH = Number(info?.windowHeight) || 0
        const safeBottom = Number(info?.safeArea?.bottom) || winH
        const inset = winH > 0 ? Math.max(0, winH - safeBottom) : 0
        const fov = (45 * Math.PI) / 180
        const hudLocalHeight = (2 * HUD_DIST * Math.tan(fov / 2)) / 0.1
        this.setData({ buttonY: -8.35 + (inset / Math.max(1, winH)) * hudLocalHeight })
      } catch (e) { /* 老基础库拿不到 safeArea 时退回无安全区的定位 */ }
    },
    detached() {
      priv(this).scene = null
      priv(this).ready = false
    },
  },

  methods: {
    onReady(e: WechatMiniprogram.CustomEvent) {
      const p = priv(this)
      p.scene = (e as any).detail?.value ?? null
      p.ready = !!p.scene
      /** 第二次 mount 时缓存过的 gltf 可能不会再触发 assets loaded；到 ready 就直接开始，gltf 晚到会自己出现 */
      p.assetsReady = true
      this.tryStart()
    },

    onAssetsLoaded() {
      priv(this).assetsReady = true
      this.paintButton()
      this.tryStart()
    },

    tryStart(): void {
      const p = priv(this)
      if (!this.data.show || !p.ready || !p.assetsReady || p.started) return
      const steps = (this.data.steps ?? []) as FlowStep[]
      if (!steps.length) return
      p.started = true
      p.index = 0
      p.phase = 'enter'
      p.startedAt = Date.now()
      p.angle = 0
      p.fromAngle = 0
      p.toAngle = 0
      p.spin = 0
      p.lastTick = Date.now()
      p.buttonBusy = false
      this.setData({ uiAlpha: 0, buttonVisible: false })
      this.setStepData(0)
      this.setCookieOpacity(1)
      this.writeCamera()
    },

    applyStepData(i: number): void {
      const steps = (this.data.steps ?? []) as FlowStep[]
      const view = normalizeFlowStep(steps[i], i)
      const bg = view.theme.bg || '#59D4B5'
      const fg = view.theme.fg || '#000000'
      this.setData({
        activeTitle: view.title,
        activeContent: view.content,
        confirmText: view.confirmText || '我知道了',
        titleColor: rgb3String(fg),
        /** 描述文字 55% 透明（与底色混合，视觉等价 opacity .55） */
        contentColor: color3String(mixColor(rgba(fg, 1), rgba(bg, 1), 0.55)),
        buttonColor: rgb3String(bg),
        buttonBgColor: rgbString(fg),
        tipColor: color3String(mixColor(rgba(fg, 1), rgba(bg, 1), 0.5)),
        stepLabel: '✓ ' + (i + 1) + ' / ' + ((this.data.steps ?? []) as FlowStep[]).length,
      })
      this.paintButton()
    },

    /** UI 全部元素（文字/按钮/指示器）共用的 alpha；由运镜状态机驱动 */
    setUiAlpha(alpha: number): void {
      const a = Math.max(0, Math.min(1, alpha))
      if (Math.abs(Number(this.data.uiAlpha) - a) < 0.004) return
      this.setData({ uiAlpha: Math.round(a * 1000) / 1000 })
      this.paintButton()
    },

    /** 给圆角胶囊 glTF 上 theme.fg 反色（glTF 的默认材质是白色） */
    paintButton(): void {
      const p = priv(this)
      const xr = (wx as any).getXrFrameSystem()
      const gltf = p.scene?.getElementById('flashies-button-gltf')?.getComponent(xr.GLTF)
      const c = String(this.data.buttonBgColor || '').split(' ').map(Number)
      const a = Number(this.data.uiAlpha) || 0
      for (const mesh of gltf?.meshes ?? []) {
        try {
          mesh.material.alphaMode = 'BLEND'
          mesh.material.setVector('u_baseColorFactor', xr.Vector4.createFromNumber(c[0] || 0, c[1] || 0, c[2] || 0, a))
        } catch (e) { /* asset 还没载入好时下一次 onAssetsLoaded 会补涂 */ }
      }
    },

    /** 最后一步离场：饼干本体也随镜头淡出（透明）；下一次入场恢复不透明 */
    setCookieOpacity(opacity: number): void {
      const p = priv(this)
      const xr = (wx as any).getXrFrameSystem()
      const gltf = p.scene?.getElementById('flashies-cookie-gltf')?.getComponent(xr.GLTF)
      for (const mesh of gltf?.meshes ?? []) {
        const mat = mesh.material
        if (!mat) continue
        try {
          mat.alphaMode = opacity < 0.999 ? 'BLEND' : 'OPAQUE'
          const v = mat.getVector('u_baseColorFactor')
          v.w = opacity
          mat.setVector('u_baseColorFactor', v)
        } catch (e) { /* 材质尚未加载完成：没有画出来，无须处理 */ }
      }
    },

    setStepData(i: number): void {
      this.applyStepData(i)
    },

    /** 由 xr-camera 的 clear-color 写背景；alpha 0 = 透明（露出页面） */
    writeBackground(color: number[]): void {
      const p = priv(this)
      const xr = (wx as any).getXrFrameSystem()
      const cam = p.scene?.getElementById('flashies-camera')?.getComponent(xr.Camera)
      cam?.setData?.({ clearColor: color })
      /** 背景受光渐变层：和 clearColor 同一 alpha / 同一帧、主题色插值时也同步（不是 UI，不跟 uiAlpha） */
      const glow = p.scene?.getElementById('flashies-bglight')?.getComponent(xr.Mesh)?.material
      try {
        glow?.setVector('u_baseColorFactor', xr.Vector4.createFromNumber(1, 1, 1, Number(color[3] ?? 1)))
      } catch (e) { /* 背景材质尚未就绪时下次 writeBackground 再补 */ }
    },

    writeCamera(): void {
      const p = priv(this)
      const camEl = p.scene?.getElementById('flashies-camera')
      if (!camEl) return
      const xr = (wx as any).getXrFrameSystem()
      const tr = camEl.getComponent(xr.Transform)
      const r = NEAR_R
      tr.position.setValue(Math.sin(p.angle) * r, 0, Math.cos(p.angle) * r)
      camEl.getComponent(xr.Camera)?.setData?.({ fov: BASE_FOV })
    },

    /** 运镜时的焦距变化：中段拉宽、落位收紧，形成 dolly-zoom 空间感 */
    writeFov(fov: number): void {
      const p = priv(this)
      const cam = p.scene?.getElementById('flashies-camera')?.getComponent((wx as any).getXrFrameSystem().Camera)
      cam?.setData?.({ fov })
    },

    onConfirmTap(): void {
      const p = priv(this)
      if (p.phase !== 'hold' || p.buttonBusy) return
      p.buttonBusy = true
      const steps = (this.data.steps ?? []) as FlowStep[]
      const last = p.index + 1 >= steps.length
      p.phase = last ? 'leave' : 'transit'
      p.startedAt = Date.now()
      p.fromAngle = p.angle
      p.toAngle = p.angle + ORBIT_RAD
      /** 不再是按钮一按就瞬间消失：uiAlpha 与离场运镜同帧开始淡出，按钮仍 visible 但 phase 已挡住重复点击 */
    },

    /** 真实时间驱动：每帧只写相机 Transform / 清屏色和模型 rotation，不走 setData */
    onTick(): void {
      const p = priv(this)
      const now = Date.now()
      const dt = p.lastTick ? Math.min(0.1, (now - p.lastTick) / 1000) : 0
      p.lastTick = now
      if (!p.scene) return
      const xr = (wx as any).getXrFrameSystem()
      const camEl = p.scene.getElementById('flashies-camera')
      const camTr = camEl?.getComponent(xr.Transform)
      const cookieEl = p.scene.getElementById('flashies-cookie-root')
      const cookieTr = cookieEl?.getComponent(xr.Transform)
      if (cookieTr) cookieTr.rotation.y = (p.spin += dt * SPIN_RAD_PER_SEC)
      if (!camTr) return

      const steps = (this.data.steps ?? []) as FlowStep[]
      const count = steps.length
      if (p.phase === 'enter') {
        const t = Math.min(1, (now - p.startedAt) / ENTER_MS)
        const e = easeInOut(t)
        const r = FAR_R + (NEAR_R - FAR_R) * e
        /** 从左上高处、斜角远距离俯冲切入正面；FOV 从 58 收到 45，画面有纵深感 */
        const a = p.angle - 0.62 * (1 - e)
        const y = 2.4 * (1 - e) * (1 - e)
        camTr.position.setValue(Math.sin(a) * r, y, Math.cos(a) * r)
        this.writeFov(BASE_FOV + 13 * (1 - e))
        this.writeBackground(mixColor([0, 0, 0, 0], rgba(normalizeFlowStep(steps[0], 0).theme.bg, 1), e))
        if (t >= 1) {
          p.phase = 'ui-in'
          p.startedAt = now
          this.writeCamera()
          this.setData({ buttonVisible: true, uiAlpha: 0 })
        }
      } else if (p.phase === 'ui-in') {
        const t = Math.min(1, (now - p.startedAt) / UI_FADE_MS)
        this.setUiAlpha(easeInOut(t))
        if (t >= 1) {
          this.setUiAlpha(1)
          p.phase = 'hold'
          p.buttonBusy = false
        }
      } else if (p.phase === 'transit') {
        const t = Math.min(1, (now - p.startedAt) / TRANSIT_MS)
        const e = easeInOut(t)
        const arc = Math.sin(Math.PI * e)
        const r = NEAR_R + (FAR_R - NEAR_R) * arc
        /** 弧线拉远时抬高镜头，再带一点横向 S 摆；中段 FOV 拉宽 */
        const a = p.fromAngle + (p.toAngle - p.fromAngle) * e + 0.22 * Math.sin(Math.PI * 2 * e)
        const y = 1.55 * arc
        camTr.position.setValue(Math.sin(a) * r, y, Math.cos(a) * r)
        this.writeFov(BASE_FOV + 12 * arc)
        const fromBg = rgba(normalizeFlowStep(steps[p.index], p.index).theme.bg, 1)
        const toBg = rgba(normalizeFlowStep(steps[p.index + 1], p.index + 1).theme.bg, 1)
        this.writeBackground(mixColor(fromBg, toBg, e))
        /** 离场运镜一开始，文本/按钮/指示器就同步淡出；下一个屏幕文本等运镜结束再更新 */
        this.setUiAlpha(1 - easeInOut(Math.min(1, (now - p.startedAt) / UI_FADE_MS)))
        if (t >= 1) {
          p.angle = p.toAngle
          p.index += 1
          this.setUiAlpha(0)
          this.setStepData(p.index)
          this.setData({ buttonVisible: true, uiAlpha: 0 })
          p.phase = 'ui-in'
          p.startedAt = now
          p.buttonBusy = false
          this.writeCamera()
        }
      } else if (p.phase === 'leave') {
        const t = Math.min(1, (now - p.startedAt) / LEAVE_MS)
        const e = easeInOut(t)
        const r = NEAR_R + (FAR_R - NEAR_R) * e
        /** 离场不是平面后退：镜头同时升高、侧摆越出画框；背景/图标/UI 同步淡出 */
        const a = p.fromAngle + (p.toAngle - p.fromAngle) * e + 0.16 * Math.sin(Math.PI * 2 * e)
        const y = 1.9 * Math.sin(Math.PI * e)
        camTr.position.setValue(Math.sin(a) * r, y, Math.cos(a) * r)
        this.writeFov(BASE_FOV + 10 * e)
        const old = rgba(normalizeFlowStep(steps[count - 1], count - 1).theme.bg, 1)
        this.writeBackground(mixColor(old, [0, 0, 0, 0], e))
        this.setCookieOpacity(1 - e)
        this.setUiAlpha(1 - easeInOut(Math.min(1, (now - p.startedAt) / UI_FADE_MS)))
        if (t >= 1) {
          p.phase = 'idle'
          this.setData({ uiAlpha: 0, contentVisible: false, buttonVisible: false, activeTitle: ' ', activeContent: ' ', confirmText: ' ' })
          this.triggerEvent('done')
        }
      }
      /** HUD 跟着相机：与相机的相对距离恒为 HUD_DIST（不把 HUD 挂 camera 子节点，camera 的旋转不继承给子节点） */
      const cx = Number(camTr.position.x) || 0
      const cy = Number(camTr.position.y) || 0
      const cz = Number(camTr.position.z) || 0
      const cr = Math.hypot(cx, cy, cz)
      const hudTr = p.scene.getElementById('flashies-hud')?.getComponent(xr.Transform)
      if (hudTr && cr > HUD_DIST) {
        const a = Math.atan2(cx, cz)
        const k = (cr - HUD_DIST) / cr
        hudTr.position.setValue(cx * k, cy * k, cz * k)
        /** 相机升到高处时 HUD 也沿视线低头，背景光渐变才铺满整个画框 */
        hudTr.rotation.setValue(-Math.asin(cy / cr), a, 0)
      }
      void count
    },
  },
})
