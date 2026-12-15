/**
 * flashies —— 全屏闪屏（XR-FRAME 全画，不含 HTML 叠层）。
 *
 * 一个 xr-scene 里把三个图标槽位预挂在同一个 3D 空间（围绕原点的圆环）：
 *   · 每个 scene 有自己的镜头语言（SCENE_CINE）：cookie 边缘→正面、flame 空中下压→正面、trophy 左下→正面；
 *     每套都有独立的 entry / exit 机位、时长与 FOV。
 *   · 入场：该 scene 的 entry 起点 → HOME_POSE（定格正对图标；图标按索引绕光轴漂移为环形分布）。
 *   · 定格：只有停稳后才淡入文字 / 按钮 / 步骤指示器；图标自己继续绕 Y 自转。
 *   · 切换：从当前 HOME 出发，用当前 scene.exit 方向作贝塞尔控制、下一 scene.entry 起点作终点；
 *     接着播放下一 scene 的 entry → 下一 HOME。旧图标不销毁、不隐藏，仍在空间里，镜头转走即可见它的延续。
 *   · 最后确认：按该 scene 的 exit 机位离开（再次降 alpha），背景/UI 同步淡出。
 *
 * 标题 / 文字 / 按钮 / 步骤条都在 XR-FRAME 里，没有 view。背景由 clearColor + bglight 渐变层组成。
 * 当前 MVP 只接了 cookie glTF；trophy / flame 的模型资产仍待接，但它们各自的镜头轨迹已可运行。
 */
import { normalizeFlowStep, type FlowStep } from '../flow-modal/flow-modal-steps'

/** 图标排在一个围绕原点的圆环上，镜头沿外圈绕行；每个定格点距自己图标仍是 4.2 世界单位 */
const ICON_RING = 1.8
const ICON_Y = 0.745
const ICON_SLOTS = 3
const ENTER_MS = 380
const TRANSIT_MS = 240
const ORBIT_RAD = 1.15
const BASE_FOV = 45
const SPIN_RAD_PER_SEC = 1.05
/** HUD 淡入 / 淡出（开场运镜结束才淡入；离场镜头一开始就同步淡出） */
const UI_FADE_MS = 180
/** HUD 放在相机前方固定距离：文本大小在推镜/换场过程中不变 */
const HUD_DIST = 2.4
const ICON_POSITIONS = [0, 1, 2].map((i) => {
  const a = i * ORBIT_RAD
  return (Math.sin(a) * ICON_RING).toFixed(4) + ' ' + ICON_Y + ' ' + (Math.cos(a) * ICON_RING).toFixed(4)
})


type Vec3 = [number, number, number]

/** 相对某个图标 home 正面的机位：yaw 绕图标局部 y 偏航，dist 是离图标的距离，y 是相机绝对高度 */
interface CinePose {
  yaw: number
  dist: number
  y: number
  fov: number
}

interface SceneCine {
  entry: CinePose
  exit: CinePose
  enterMs: number
  exitMs: number
}

/** 镜头定格位：沿用画面布局（图标在中线上方、文字 HUD 自动跟相机） */
const HOME_POSE: CinePose = { yaw: 0, dist: 4.2, y: 0, fov: 45 }

/**
 * 每个图标一套独立镜头语言（绕图标本体，不是统一绕原点）：
 *  - 饼干：从边缘近侧旋转推近到正面；最后离场时转去另一侧边缘。
 *  - 火焰：从空中高位俯冲 + 下压，旋到正面；从另一侧拉远。
 *  - 奖杯：从左下低位旋到正面；离场从右上高位远离。
 * 非末屏的「离场」在 transit 阶段作为贝塞尔控制方向，终点对齐下一个图标的 entry 起点（动作首尾相接）。
 */
const SCENE_CINE: Record<string, SceneCine> = {
  cookie: {
    entry: { yaw: -1.02, dist: 4.55, y: 0.12, fov: 53 },
    exit: { yaw: 0.98, dist: 4.65, y: 0.25, fov: 48 },
    enterMs: 380,
    exitMs: 380,
  },
  flame: {
    entry: { yaw: -0.28, dist: 4.65, y: 3.2, fov: 58 },
    exit: { yaw: 0.78, dist: 8.4, y: 0.75, fov: 54 },
    enterMs: 460,
    exitMs: 420,
  },
  trophy: {
    entry: { yaw: -0.92, dist: 4.55, y: -1.15, fov: 53 },
    exit: { yaw: 0.62, dist: 8.4, y: 3.05, fov: 49 },
    enterMs: 440,
    exitMs: 420,
  },
}

function cineOf(scene: string): SceneCine {
  return SCENE_CINE[scene] ?? SCENE_CINE.cookie!
}

/** 图标圆环上的序号 -> 世界机位（camera + aim target + fov）。yaw 以该图标正面为 0。 */
function worldPose(i: number, pose: CinePose): { cam: Vec3; target: Vec3; fov: number } {
  const base = i * ORBIT_RAD
  const d = base + pose.yaw
  const px = Math.sin(base) * ICON_RING
  const pz = Math.cos(base) * ICON_RING
  const ox = Math.sin(d)
  const oz = Math.cos(d)
  return {
    cam: [px + ox * pose.dist, pose.y, pz + oz * pose.dist],
    target: [px - ox * ICON_RING, 0, pz - oz * ICON_RING],
    fov: pose.fov,
  }
}

function lerpPose(a: CinePose, b: CinePose, t: number): CinePose {
  return {
    yaw: a.yaw + (b.yaw - a.yaw) * t,
    dist: a.dist + (b.dist - a.dist) * t,
    y: a.y + (b.y - a.y) * t,
    fov: a.fov + (b.fov - a.fov) * t,
  }
}

function vlerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function vsub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function vadd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

function vmul(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k]
}

/** 三次贝塞尔：从 A 的 home 出发，控制点顺 A 的 exit 方向，按 B 的 entry 切线收进 B 的 entry 起点 */
function bezier3(a: Vec3, b: Vec3, c: Vec3, d: Vec3, t: number): Vec3 {
  const u = 1 - t
  const [a0, a1, a2] = a
  const [b0, b1, b2] = b
  const [c0, c1, c2] = c
  const [d0, d1, d2] = d
  const mix = (p0: number, p1: number, p2: number, p3: number) =>
    u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
  return [mix(a0, b0, c0, d0), mix(a1, b1, c1, d1), mix(a2, b2, c2, d2)]
}

function bezierNum(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
}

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
    iconCount: 0,
    iconPos: ICON_POSITIONS,
  },

  observers: {
    'show, steps'(show: boolean) {
      if (!show) {
        priv(this).phase = 'idle'
        priv(this).started = false
        /** HUD 不走 visible=false（XR 的 xr-text 一旦被父级藏过，重新显示时不刷新 value）；用清文本代替 */
        this.setData({ uiAlpha: 0, buttonVisible: false, contentVisible: false, iconCount: 0, activeTitle: ' ', activeContent: ' ', confirmText: ' ' })
        this.writeBackground([0, 0, 0, 0])
        return
      }
      /** xr-text 的 value 对『空 → 非空』的更新不生效；在场景创建前就放进第一步的文案 */
      const initial = (this.data.steps ?? []) as FlowStep[]
      this.setData({ contentVisible: true, iconCount: Math.min(ICON_SLOTS, initial.length) })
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
      p.spin = 0
      p.lastTick = Date.now()
      p.buttonBusy = false
      this.setData({ uiAlpha: 0, buttonVisible: false })
      this.setStepData(0)
      this.setIconsOpacity(1)
      const cine = cineOf(String((steps[0] as any)?.scene || 'cookie'))
      this.writePose(worldPose(0, cine.entry))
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

    /** 最后一步离场：三维里预挂的图标全部同步淡出（透明）；下一次入场恢复不透明。中间换场不淡旧图标 */
    setIconsOpacity(opacity: number): void {
      const p = priv(this)
      const xr = (wx as any).getXrFrameSystem()
      for (let i = 0; i < ICON_SLOTS; i++) {
        const gltf = p.scene?.getElementById('flashies-icon-' + i)?.getComponent(xr.GLTF)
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

    /** 把一组世界机位写进 camera/aim/fov；HUD 随后按 camera→aim 的视线自动跟上 */
    writePose(pose: { cam: Vec3; target: Vec3; fov: number }): void {
      const p = priv(this)
      const scene = p.scene
      if (!scene) return
      const xr = (wx as any).getXrFrameSystem()
      const camEl = scene.getElementById('flashies-camera')
      camEl?.getComponent(xr.Transform)?.position.setValue(pose.cam[0], pose.cam[1], pose.cam[2])
      camEl?.getComponent(xr.Camera)?.setData?.({ fov: pose.fov })
      scene.getElementById('flashies-aim')?.getComponent(xr.Transform)?.position.setValue(pose.target[0], pose.target[1], pose.target[2])
    },

    onConfirmTap(): void {
      const p = priv(this)
      if (p.phase !== 'hold' || p.buttonBusy) return
      p.buttonBusy = true
      const steps = (this.data.steps ?? []) as FlowStep[]
      const last = p.index + 1 >= steps.length
      p.phase = last ? 'leave' : 'transit'
      p.startedAt = Date.now()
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
      p.spin += dt * SPIN_RAD_PER_SEC
      for (let i = 0; i < ICON_SLOTS; i++) {
        const iconTr = p.scene.getElementById('flashies-icon-' + i)?.getComponent(xr.Transform)
        if (iconTr) iconTr.rotation.y = i * ORBIT_RAD + p.spin
      }
      if (!camTr) return

      const steps = (this.data.steps ?? []) as FlowStep[]
      const count = steps.length
      const sceneName = (i: number) => String((steps[i] as any)?.scene || 'cookie')
      const bgOf = (i: number) => rgba(normalizeFlowStep(steps[i], i).theme.bg, 1)

      if (p.phase === 'enter') {
        const idx = p.index
        const cine = cineOf(sceneName(idx))
        const t = Math.min(1, (now - p.startedAt) / (cine.enterMs || ENTER_MS))
        const e = easeInOut(t)
        this.writePose(worldPose(idx, lerpPose(cine.entry, HOME_POSE, e)))
        if (idx === 0) this.writeBackground(mixColor([0, 0, 0, 0], bgOf(0), e))
        else this.writeBackground(bgOf(idx))
        if (t >= 1) {
          this.writePose(worldPose(idx, HOME_POSE))
          p.phase = 'ui-in'
          p.startedAt = now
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
        const cur = p.index
        const next = cur + 1
        const t = Math.min(1, (now - p.startedAt) / TRANSIT_MS)
        const e = easeInOut(t)
        const fromHome = worldPose(cur, HOME_POSE)
        const fromExit = worldPose(cur, cineOf(sceneName(cur)).exit)
        const toEntry = worldPose(next, cineOf(sceneName(next)).entry)
        const toHome = worldPose(next, HOME_POSE)
        /** A 的离场方向是贝塞尔起点切线；B 的入场切线收在终点；A 的 exit、B 的 entry 无缝接上 */
        const c1cam = vadd(fromHome.cam, vmul(vsub(fromExit.cam, fromHome.cam), 0.55))
        const c2cam = vadd(toEntry.cam, vmul(vsub(toHome.cam, toEntry.cam), 0.25))
        const c1t = vadd(fromHome.target, vmul(vsub(fromExit.target, fromHome.target), 0.55))
        const c2t = vadd(toEntry.target, vmul(vsub(toHome.target, toEntry.target), 0.25))
        this.writePose({
          cam: bezier3(fromHome.cam, c1cam, c2cam, toEntry.cam, e),
          target: bezier3(fromHome.target, c1t, c2t, toEntry.target, e),
          fov: bezierNum(fromHome.fov, fromExit.fov, toHome.fov, toEntry.fov, e),
        })
        this.writeBackground(mixColor(bgOf(cur), bgOf(next), e))
        this.setUiAlpha(1 - easeInOut(Math.min(1, (now - p.startedAt) / UI_FADE_MS)))
        if (t >= 1) {
          p.index = next
          this.writePose(toEntry)
          this.setUiAlpha(0)
          this.setStepData(next)
          p.phase = 'enter'
          p.startedAt = now
          this.setData({ buttonVisible: true, uiAlpha: 0 })
        }
      } else if (p.phase === 'leave') {
        const idx = p.index
        const cine = cineOf(sceneName(idx))
        const t = Math.min(1, (now - p.startedAt) / (cine.exitMs || 380))
        const e = easeInOut(t)
        this.writePose(worldPose(idx, lerpPose(HOME_POSE, cine.exit, e)))
        this.writeBackground(mixColor(bgOf(idx), [0, 0, 0, 0], e))
        this.setIconsOpacity(1 - e)
        this.setUiAlpha(1 - easeInOut(Math.min(1, (now - p.startedAt) / UI_FADE_MS)))
        if (t >= 1) {
          p.phase = 'idle'
          this.setData({ uiAlpha: 0, contentVisible: false, buttonVisible: false, activeTitle: ' ', activeContent: ' ', confirmText: ' ' })
          this.triggerEvent('done')
        }
      }
      /** HUD 跟着相机：与相机的相对距离恒为 HUD_DIST（不把 HUD 挂 camera 子节点，camera 的旋转不继承给子节点） */
      const aimTr = p.scene.getElementById('flashies-aim')?.getComponent(xr.Transform)
      const cx = Number(camTr.position.x) || 0
      const cy = Number(camTr.position.y) || 0
      const cz = Number(camTr.position.z) || 0
      const tx = Number(aimTr?.position.x) || 0
      const ty = Number(aimTr?.position.y) || 0
      const tz = Number(aimTr?.position.z) || 0
      const dx = cx - tx
      const dy = cy - ty
      const dz = cz - tz
      const dist = Math.hypot(dx, dy, dz)
      const hudTr = p.scene.getElementById('flashies-hud')?.getComponent(xr.Transform)
      if (hudTr && dist > HUD_DIST) {
        /** HUD 永远挂在 camera→aim 的视线前方 HUD_DIST 处，并反转朝回相机（含俯仰）；光渐变层/阴影才铺满视角 */
        const k = HUD_DIST / dist
        hudTr.position.setValue(cx - dx * k, cy - dy * k, cz - dz * k)
        hudTr.rotation.setValue(-Math.asin(dy / dist), Math.atan2(dx, dz), 0)
      }
    },
  },
})
