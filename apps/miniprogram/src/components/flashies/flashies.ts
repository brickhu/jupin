/**
 * flashies —— 全屏闪屏（XR-FRAME 全画，不含 HTML 叠层）。
 *
 * 预挂的 3 个图标槽位在同一个 3D 空间的纵深序列上（X 向右、Y 起伏、Z 越来越深）：
 *   ICON_CENTERS = [(0,.745,0), (0.9,.95,-5.5), (1.8,.65,-11)]（纵深为主，X/Y 错位；相机在右前侧约34°）。
 *   · 相机只有一套通用语言，与 scene 无关（右前/左前侧视角交替，约34°）：
 *     开场从空中高位旋转推近到第一个图标正面；切换沿纵深继续推进（带一点横向弧线）到下一图标正面；
 *     最后从另一侧高位远离这个 3D 空间。
 *   · 只有定格后文字/按钮/步骤指示器才淡入；点确认后 UI 随离场运镜同步淡出。
 *   · 3D 图标模型按 steps[i].scene 分配 cookie / trophy / flame（资产层自带动画是后续细节）。
 *   · 切换时旧图标临时保留在空间里，进入下一屏定格阶段只显示当前图标（iconShown 遮罩）。
 */
import { normalizeFlowStep, type FlowStep } from './flashies-steps'
import { playSound } from '../../lib/audio/play'

/** 图标在同一个 3D 空间里的纵深序列：X 向右、Y 起伏、Z 越来越深；镜头从图标前方的 4.2 单位处看它 */
const ICON_Y = 0.745
const ICON_SLOTS = 3
const ICON_CENTERS: Vec3[] = [
  [0, ICON_Y, 0],
  [0.9, 0.95, -5.5],
  [1.8, 0.65, -11.0],
]
/** 镜头在队列的左右前侧交替（约34°）看图标：奇数屏右前、偶数屏左前；相机同时沿 Z 从近到远推进 */
const HOME_SIDE_X = 2.3
const HOME_FRONT_Z = 3.4
/** 镜头略高于瞄准点：从正面平视过渡到适度俯瞰，能看见石/木的顶面 */
const HOME_CAMERA_LIFT = 0.55
const ENTER_MS = 380
const TRANSIT_MS = 360
const LEAVE_MS = 420
const BASE_FOV = 45
const SPIN_RAD_PER_SEC = 1.05
/** HUD 淡入 / 淡出（开场运镜结束才淡入；离场镜头一开始就同步淡出） */
const UI_FADE_MS = 180
/** HUD 放在相机前方固定距离：文本大小在推镜/换场过程中不变 */
const HUD_DIST = 2.4
/** 各 GLB 实测底部 y 差异补偿：三者在 scale 0.0018 下底面统一到 world y≈0.238 */
const ICON_VISUAL_X = [0.0338, 0.0338, -0.0452]
const ICON_VISUAL_LIFT = [-0.0773, -0.0683, 0.3694]
const ICON_POSITIONS = ICON_CENTERS.map((p, i) => [p[0] + ICON_VISUAL_X[i]!, p[1] + ICON_VISUAL_LIFT[i]!, p[2]].join(' '))
const ICON_FIRE_POS = ICON_CENTERS.map((p, i) => (p[0] + ICON_VISUAL_X[i]!) + ' ' + (p[1] - 0.58 + ICON_VISUAL_LIFT[i]!) + ' ' + p[2])


type Vec3 = [number, number, number]

interface CameraPose {
  cam: Vec3
  target: Vec3
  fov: number
}

/** 第 i 个图标的定格正面机位：相机在它正前方 4.2（同样保持 icon 在画面上方 5%/45% 的构图） */
function homeCamera(i: number): CameraPose {
  const p = ICON_CENTERS[i] ?? ICON_CENTERS[0]!
  const side = (i % 2 === 0 ? 1 : -1) * HOME_SIDE_X
  return { cam: [p[0] + side, p[1] - ICON_Y + HOME_CAMERA_LIFT, p[2] + HOME_FRONT_Z], target: [p[0], p[1] - ICON_Y, p[2]], fov: BASE_FOV }
}

function vlerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function quadratic3(a: Vec3, ctrl: Vec3, b: Vec3, t: number): Vec3 {
  const u = 1 - t
  const [a0, a1, a2] = a
  const [c0, c1, c2] = ctrl
  const [b0, b1, b2] = b
  return [
    u * u * a0 + 2 * u * t * c0 + t * t * b0,
    u * u * a1 + 2 * u * t * c1 + t * t * b1,
    u * u * a2 + 2 * u * t * c2 + t * t * b2,
  ]
}

interface FlamePiece { mat: any; emissive: number[]; color: number[] }
interface FlameAnim { step: number; start: number; pieces: FlamePiece[] }

const FLAME_LIGHT_MS = 420

type Phase = 'idle' | 'enter' | 'ui-in' | 'hold' | 'transit' | 'leave'

interface Internals {
  scene: any
  ready: boolean
  assetsReady: boolean
  started: boolean
  index: number
  phase: Phase
  startedAt: number
  spin: number
  lastTick: number
  buttonBusy: boolean
  soundStep: number
  soundStart: number
  soundFired: boolean[]
  flameAnim: FlameAnim | null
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
  if (p.spin === undefined) p.spin = 0
  if (p.lastTick === undefined) p.lastTick = 0
  if (p.buttonBusy === undefined) p.buttonBusy = false
  if (p.soundStep === undefined) p.soundStep = -1
  if (p.soundStart === undefined) p.soundStart = 0
  if (p.soundFired === undefined) p.soundFired = []
  if (p.flameAnim === undefined) p.flameAnim = null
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

function iconAssetOf(scene: string): string {
  if (scene === 'trophy') return 'flashies-trophy'
  if (scene === 'flame') return 'flashies-flame'
  return 'flashies-cookie'
}

/**
 * 图标自己的入场动画时间轴（不是相机的时间轴）：at 从该图标开始“出场”起算，触发它自己的声音。
 * 例如饼干 220ms 落地闷响、奖杯/火焰 0ms 出场声。音效属于 scene 动画，后续真实图标动画也共用这条表。
 */
const SCENE_ENTER_SOUNDS: Record<string, Array<{ at: number; src: string }>> = {
  cookie: [{ at: 220, src: '/assets/cookie-land.wav' }],
  trophy: [{ at: 0, src: '/assets/trophy.wav' }],
  flame: [{ at: 0, src: '/assets/match.wav' }],
}

function sceneEnterSounds(scene: string): Array<{ at: number; src: string }> {
  return SCENE_ENTER_SOUNDS[scene] ?? SCENE_ENTER_SOUNDS.cookie ?? []
}

function easeInOut(t: number): number {
  return t * t * (3 - 2 * t)
}

/** 和 app.wxss 的 page 正常字体一致（XR-FRAME Text 内部把 fontFamily 写死为 Arial） */
/** 与 app.wxss 的 page font-family 完全一致：XR Text 要手动传字体名，这里继承页面默认字体栈 */
const PROJECT_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif"

/**
 * XR-FRAME 内置 Text._updateRenderData 把字体写死成 Arial，中文会落到难看的 fallback。
 * 装上同一段排版逻辑，用平台默认 sans-serif（跟随小程序默认字体），标题按 QueryGlyphs 的 bold 标志生成真粗体，不再靠三份偏移叠字。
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
        const glyphs = Text.QueryGlyphs(this.scene, this._value, false, data.size >= 0.9, data.size, PROJECT_FONT_FAMILY)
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


/** 透明底色上只显示投影：receive-shadow 的阴影强度写进 alpha，不受光处完全透明（XR-FRAME 自定义 effect） */
function installShadowCatcherEffect(): void {
  const xr: any = (wx as any).getXrFrameSystem?.()
  if (!xr || xr.__flashiesShadowCatcherRegistered) return
  try {
    xr.registerEffect('flashies-shadow-catcher', (scene: any) => scene.createEffect({
      name: 'flashies-shadow-catcher',
      properties: [{ key: 'u_shadowColor', type: xr.EUniformType.FLOAT4, default: [0.04, 0.07, 0.13, 0.55] }],
      defaultRenderQueue: 3000,
      passes: [{
        renderStates: { cullOn: false, blendOn: true, depthWrite: false },
        lightMode: 'ForwardBase',
        useMaterialRenderStates: true,
        shaders: [0, 1],
      }],
      shaders: [
        `#version 100
attribute vec3 a_position;
uniform mat4 u_view;
uniform mat4 u_projection;
uniform mat4 u_world;
varying highp vec3 v_worldPos;
void main() {
  v_worldPos = (u_world * vec4(a_position, 1.0)).xyz;
  gl_Position = u_projection * u_view * u_world * vec4(a_position, 1.0);
}`,
        `#version 100
precision mediump float;
uniform highp vec4 u_shadowColor;
varying highp vec3 v_worldPos;
void main() {
  float sh = 0.0;
#ifdef WX_RECEIVE_SHADOW
  sh = shadowCalculation(v_worldPos);
#endif
  gl_FragData[0] = vec4(u_shadowColor.rgb, u_shadowColor.a * (1.0 - sh));
}`,
      ],
    }))
    xr.__flashiesShadowCatcherRegistered = true
  } catch (e) { console.warn('[flashies] shadow catcher effect', e) }
}

// 必须早于 xr-asset-material 解析：模块加载时就注册自定义 effect
try { installShadowCatcherEffect() } catch (e) { /* no xr env */ }

Component({
  properties: {
    /** 是否展示；父级用 wx:if 挂载，show 变 false 时卸载，避免不可见 XR 画布拦截点击 */
    show: { type: Boolean, value: false },
    /** 与 flashies 同一套 FlowStep：顺序 = 播放顺序（每项 title/content/theme/confirm/scene） */
    steps: { type: Array, value: [] as FlowStep[] },
    width: { type: Number, value: 0 },
    height: { type: Number, value: 0 },
  },

  data: {
    /** show=false 时也把 3D 场景内容藏掉（组件卸载前的一帧不留下可见画布） */
    contentVisible: false,
    /** xr-text 的 value 从空串起步后不会刷新 glyph；不可见时也用空格占位，不用空串 */
    activeTitle: ' ',
    activeContent: ' ',
    confirmText: ' ',
    /** 3 通道 + `uiAlpha` 拼成 uniform 的 rgba */
    titleColor: '0 0 0',
    contentColor: '0 0 0',
    /** 旧 flashies：按钮底用 theme.fg、字用 theme.bg */
    buttonColor: '1 1 1',
    buttonBgColor: '0 0 0 1',
    tipColor: '0 0 0',
    stepLabel: ' ',
    uiAlpha: 0,
    /** 底部按钮中心（HUD 局部坐标）；attached 时按安全区向上抬 */
    buttonY: -8.35,
    buttonVisible: false,
    iconCount: 0,
    iconShown: [false, false, false] as boolean[],
    iconPos: ICON_POSITIONS,
    iconFirePos: ICON_FIRE_POS,
    iconModels: ['flashies-cookie', 'flashies-cookie', 'flashies-cookie'] as string[],
  },

  observers: {
    'show, steps'(show: boolean) {
      if (!show) {
        priv(this).phase = 'idle'
        priv(this).started = false
        priv(this).soundStep = -1
        /** HUD 不走 visible=false（XR 的 xr-text 一旦被父级藏过，重新显示时不刷新 value）；用清文本代替 */
        this.setData({ uiAlpha: 0, buttonVisible: false, contentVisible: false, iconCount: 0, iconShown: [false, false, false], activeTitle: ' ', activeContent: ' ', confirmText: ' ' })
        this.writeBackground([0, 0, 0, 0])
        return
      }
      /** xr-text 的 value 对『空 → 非空』的更新不生效；在场景创建前就放进第一步的文案 */
      const initial = (this.data.steps ?? []) as FlowStep[]
      const iconModels = [0, 1, 2].map((i) => iconAssetOf(String((initial[i] as any)?.scene || (i === 0 ? 'cookie' : ''))))
      this.setData({ contentVisible: true, iconCount: Math.min(ICON_SLOTS, initial.length), iconModels })
      if (initial.length) this.applyStepData(0)
      this.tryStart()
    },
  },

  lifetimes: {
    created() {
      installProjectFont()
      installShadowCatcherEffect()
    },
    attached() {
      installProjectFont()
      installShadowCatcherEffect()
      /** 画布底部 5% 先留空，再把按钮上抬一个 safe-area-inset-bottom；HUD 局部 1 单位 = 0.1 世界 / 透视高度约 66px */
      try {
        const info: any = (wx as any).getWindowInfo?.()
        const winH = Number(info?.windowHeight) || 0
        const safeBottom = Number(info?.safeArea?.bottom) || winH
        const inset = winH > 0 ? Math.max(0, winH - safeBottom) : 0
        const fov = (45 * Math.PI) / 180
        const hudLocalHeight = (2 * HUD_DIST * Math.tan(fov / 2)) / 0.1
        // 真实业务页没有传 width/height（只有 ui-kit 传）；xr-frame 需要物理像素画布尺寸，否则只有 300px 窄条/不进 ready
        const dpr = Math.max(1, Number(info?.pixelRatio) || 2)
        const width = Number(this.data.width) || Math.round((Number(info?.windowWidth) || 375) * dpr)
        const height = Number(this.data.height) || Math.round((Number(info?.windowHeight) || 667) * dpr)
        this.setData({ width, height, buttonY: -8.35 + (inset / Math.max(1, winH)) * hudLocalHeight })
      } catch (e) { /* 老基础库拿不到 safeArea 时退回无安全区的定位 */ }
    },
    detached() {
      // wx:if 关闭弹层时也会走 detached；这是正常收尾而不是中断，不能再派 interrupt，否则父级会重复落账/导航
      priv(this).scene = null
      priv(this).ready = false
    },
  },

  pageLifetimes: {
    hide() {
      if (this.data.show) this.triggerEvent('interrupt')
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
      this.setIconShown([0])
      this.setIconsOpacity(1)
      this.writePose(homeCamera(0))
      this.beginIconSound(0, p.startedAt)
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

    /** 某一步的图标开始“出场”：重置它自己的入场动画音效时间轴；at=0 的立即响 */
    beginIconSound(step: number, now: number): void {
      const steps = (this.data.steps ?? []) as FlowStep[]
      const scene = String((steps[step] as any)?.scene || 'cookie')
      const cues = sceneEnterSounds(scene)
      const p = priv(this)
      p.soundStep = step
      p.soundStart = now
      p.soundFired = cues.map(() => false)
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]
        if (cue && cue.at <= 0) {
          p.soundFired[i] = true
          playSound(cue.src)
        }
      }
      this.startFlameAnim(step, now)
    },

    /** 每帧沿该图标自己的入场动画时钟触发音效（每个 cue 仅一次） */
    tickIconSound(now: number): void {
      const p = priv(this)
      if (p.soundStep < 0) return
      const steps = (this.data.steps ?? []) as FlowStep[]
      const scene = String((steps[p.soundStep] as any)?.scene || 'cookie')
      const cues = sceneEnterSounds(scene)
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i]
        if (!cue || p.soundFired[i]) continue
        if (now - p.soundStart >= cue.at) {
          p.soundFired[i] = true
          playSound(cue.src)
        }
      }
    },

    /** 火焰自己的出场动画：从全透明（玻璃未点亮）→打亮；记录每块材质的原始发光色 */
    startFlameAnim(step: number, now: number): void {
      const p = priv(this)
      p.flameAnim = null
      const steps = (this.data.steps ?? []) as FlowStep[]
      if (String((steps[step] as any)?.scene || 'cookie') !== 'flame') return
      const xr = (wx as any).getXrFrameSystem()
      const gltf = p.scene?.getElementById('flashies-icon-' + step)?.getComponent(xr.GLTF)
      const pieces: FlamePiece[] = []
      for (const mesh of gltf?.meshes ?? []) {
        const mat = mesh.material
        if (!mat) continue
        let base = (mat as any).__flashiesFlameBase
        if (!base) {
          const ev = mat.getVector('u_emissiveFactor')
          const cv = mat.getVector('u_baseColorFactor')
          base = { e: ev?._raw ? Array.from(ev._raw as ArrayLike<number>) : [0, 0, 0], c: cv?._raw ? Array.from(cv._raw as ArrayLike<number>) : [1, 1, 1, 1] }
          ;(mat as any).__flashiesFlameBase = base
        }
        try { mat.alphaMode = 'BLEND' } catch (e) { /* ignore */ }
        pieces.push({ mat, emissive: base.e, color: base.c })
      }
      p.flameAnim = { step, start: now, pieces }
    },

    /** 逐帧：入场透明→亮起并带发光；定格时灯光呼吸/闪烁；最后离场时灯灭（alpha 由 setIconsOpacity 同步淡出） */
    tickFlameAnim(now: number): void {
      const p = priv(this)
      const anim = p.flameAnim
      if (!anim || p.soundStep !== anim.step) return
      const xr = (wx as any).getXrFrameSystem()
      const elapsed = now - anim.start
      const t = Math.max(0, Math.min(1, elapsed / FLAME_LIGHT_MS))
      const lit = easeInOut(t)
      const flick = 0.86 + 0.14 * Math.sin(elapsed * 0.012) + 0.06 * Math.sin(elapsed * 0.021 + 1.3)
      let dim = 1
      if (p.phase === 'leave' && p.index === anim.step) dim = Math.max(0, 1 - (now - p.startedAt) / LEAVE_MS)
      const factor = lit * flick * dim
      for (const piece of anim.pieces) {
        try {
          const [er = 0, eg = 0, eb = 0] = piece.emissive
          const [cr = 1, cg = 1, cb = 1] = piece.color
          piece.mat.setVector('u_emissiveFactor', xr.Vector3.createFromNumber(er * factor, eg * factor, eb * factor))
          if (p.phase !== 'leave') {
            piece.mat.setVector('u_baseColorFactor', xr.Vector4.createFromNumber(cr, cg, cb, lit))
          }
        } catch (e) { /* miss 一个 uniform 不影响其它材质 */ }
      }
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

    /** 只显示当前图标的槽位；切换期间临时显示「当前 + 下一个」，进入下一屏的入场阶段仍保留旧图标，定格前收回 */
    setIconShown(list: number[]): void {
      const next = [false, false, false]
      for (const i of list) if (i >= 0 && i < ICON_SLOTS) next[i] = true
      this.setData({ iconShown: next })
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
      const current = normalizeFlowStep(steps[p.index], p.index)
      this.triggerEvent('confirm', { key: current.key, index: p.index, last })
      p.phase = last ? 'leave' : 'transit'
      p.startedAt = Date.now()
      if (!last) {
        this.setIconShown([p.index, p.index + 1])
        this.beginIconSound(p.index + 1, p.startedAt)
      }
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
        if (iconTr) iconTr.rotation.y = p.spin
      }
      if (!camTr) return
      this.tickIconSound(now)
      this.tickFlameAnim(now)

      const steps = (this.data.steps ?? []) as FlowStep[]
      const count = steps.length
      const bgOf = (i: number) => rgba(normalizeFlowStep(steps[i], i).theme.bg, 1)

      if (p.phase === 'enter') {
        const t = Math.min(1, (now - p.startedAt) / ENTER_MS)
        const e = easeInOut(t)
        /** 通用开场：从空中高位偏左旋到第一图标正面，FOV 固定45；透明→背景色 */
        const home = homeCamera(0)
        const air: Vec3 = [home.cam[0] - 6.2, home.cam[1] + 2.4, home.cam[2] + 2.8]
        const mid: Vec3 = [(air[0] + home.cam[0]) / 2, (air[1] + home.cam[1]) / 2, (air[2] + home.cam[2]) / 2]
        const cam = quadratic3(air, [mid[0] + 1.5, mid[1] + 0.8, mid[2]], home.cam, e)
        this.writePose({ cam, target: home.target, fov: BASE_FOV })
        this.writeBackground(mixColor([0, 0, 0, 0], bgOf(0), e))
        if (t >= 1) {
          p.phase = 'ui-in'
          p.startedAt = now
          this.setIconShown([p.index])
          this.writePose(homeCamera(p.index))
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
        /** 通用切换：沿纵深向前推进；横向左右交替摆（S 形交错），FOV 固定、不缩放背景 */
        const from = homeCamera(p.index)
        const to = homeCamera(p.index + 1)
        const mid: Vec3 = [(from.cam[0] + to.cam[0]) / 2, (from.cam[1] + to.cam[1]) / 2, (from.cam[2] + to.cam[2]) / 2]
        const sway = (p.index % 2 === 0 ? -1 : 1) * 1.6
        const ctrl: Vec3 = [mid[0] + sway, mid[1] + 0.5, mid[2]]
        const cam = quadratic3(from.cam, ctrl, to.cam, e)
        const target = vlerpVec(from.target, to.target, e)
        this.writePose({ cam, target, fov: BASE_FOV })
        this.writeBackground(mixColor(bgOf(p.index), bgOf(p.index + 1), e))
        this.setUiAlpha(1 - easeInOut(Math.min(1, (now - p.startedAt) / UI_FADE_MS)))
        if (t >= 1) {
          p.index += 1
          this.setUiAlpha(0)
          this.setStepData(p.index)
          this.setIconShown([p.index])
          p.phase = 'ui-in'
          p.startedAt = now
          p.buttonBusy = false
          this.writePose(homeCamera(p.index))
          this.setData({ buttonVisible: true, uiAlpha: 0 })
        }
      } else if (p.phase === 'leave') {
        const t = Math.min(1, (now - p.startedAt) / LEAVE_MS)
        const e = easeInOut(t)
        /** 通用收尾：从当前图标前方，经另一侧（右上高位）远离 3D 空间；FOV 不缩放，图标只做 alpha 淡出 */
        const home = homeCamera(p.index)
        const exitCam: Vec3 = [home.target[0] + 7.2, home.target[1] + 3.2, home.target[2] + 8.2]
        const mid: Vec3 = [(home.cam[0] + exitCam[0]) / 2, (home.cam[1] + exitCam[1]) / 2, (home.cam[2] + exitCam[2]) / 2]
        const ctrl: Vec3 = [mid[0] + 1.1, mid[1] + 0.8, mid[2]]
        this.writePose({ cam: quadratic3(home.cam, ctrl, exitCam, e), target: home.target, fov: BASE_FOV })
        this.writeBackground(mixColor(bgOf(p.index), [0, 0, 0, 0], e))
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
