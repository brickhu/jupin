// @ts-nocheck -- vendored three.js is JS-only; this module owns the shared Scene / PerspectiveCamera / WebGLRenderer.
/**
 * flashies-three 的共享全屏舞台：**一个 Scene + 一台透视相机 + 一个全屏 WebGLRenderer**。
 *
 * ── 空间 ─────────────────────────────────────────────────────────────────────
 * 三个槽位（第 i 步的图标）共用同一套世界坐标：x / z 取 F3_ICON_CENTERS[i] 的纵深序列，
 * 每个槽位按 `steps[i].scene` 建 cookie / trophy / flame 的 root（`createFlashiesModel`），
 * 三屏的底边统一落在 F3_GROUND_Y（= F3_ICON_CENTERS[0].y − 0.5069 = 0.238）这张水平面上：
 *   `scale = 0.65 × 2 × dist × tan(fov/2) × aspect / max(bounds.width, bounds.height)`
 *   `root.position.y = F3_GROUND_Y + bounds.height / 2 × scale`
 * 于是屏上最大边 ≈ 画框宽的 68%（要求 60–70%），中心在画框中心上方 ≈ 22%（XR 实拍 22.7%）。
 * 旧的 F3_VISUAL_X / F3_VISUAL_LIFT 是给 GLB 做「视觉中心 / 底面」补偿的；新模型已把 root 原点
 * 规整到包围盒中心，再叠加旧偏移会让三屏底边离开同一 groundY，所以这里不用它们。
 *
 * ── 机位（与 XR flashies 的 timeline 一致）────────────────────────────────────
 *  · home：相对当前 root 中心，相机在 (side = ±2.3, lift = 0.55, front = 3.4)，瞄准 root 下方 F3_ICON_Y；
 *    i 为偶数时 side=+2.3（右前）、i 为奇数时 side=−2.3（左前）。
 *  · enter（F3_ENTER_MS=380）：从空中高位（home.cam + [-6.2, +2.4, +2.8]）沿二次贝塞尔推到 home，
 *    控制点在路径中点 + [1.5, 0.8, 0]。
 *  · ui-in（F3_UI_FADE_MS，UI 由 ui.ts 淡入）/ hold：定格 home。
 *  · transit（F3_TRANSIT_MS=360）：home(i) → home(i+1)，目标线性插值，控制点在相机中点 +（±1.6, +0.5, 0），
 *    左右交替。
 *  · leave（F3_LEAVE_MS=420）：经右上高位（target + [7.2, 3.2, 8.2]）远离，控制点在中点 + [1.1, 0.8, 0]；
 *    模型按 exitProgress 淡出。
 *  所有进度都先过 easeInOut(t) = t²(3−2t)（与 XR 同一曲线）。
 *
 * ── 驱动方式 ─────────────────────────────────────────────────────────────────
 * index.ts 的阶段状态机只在阶段切换时调用 `setStep(index, phase, startMs)`；
 * 每帧调用 `renderAt(nowMs)`（同一个 Date.now() 时钟）。模型自身的 `update(t, exitProgress)`
 * 只负责弹入/自转/粒子/材质淡出，root 的摆放、灯光跟随与相机都由本模块负责。
 *
 * ── 平台陷阱：画布层级与背景色 ───────────────────────────────────────────────
 * 本机微信开发者工具实测：同屏两张 WebGL canvas 叠放时，#f3c（3D）始终画在 #f3ui（HUD）之上，
 * DOM 顺序 / z-index / transform 都改不了（早期方块 #f3c 只盖住上半屏，所以没暴露）。
 * ⇒ 3D canvas 必须保持透明（clear alpha 0），让下方 HUD canvas 透出来；主题底色由外层 view 的
 *   `background:{{bg}}` 提供，enter / transit / leave 的颜色 tween 也由 index.ts 逐帧 setData 驱动。
 *   XR 同款整屏 bglight 径向光层是外层 view 里的一张普通 <image>（flashies-bglight.png，垫在两张原生
 *   canvas 下面，opacity 跟底色 alpha 同步）——不要把它塞进 3D canvas：3D 在最上层，会把 HUD 盖住。
 * 本模块不画背景色（不要再把 clearColor 设成不透明，否则 HUD 会被整个盖住）。
 *
 * ⚠️ 画布必须与窗口同尺寸（width/height = windowWidth/windowHeight，CSS 100vw×100vh）：
 * 透视投影的 aspect 和 65% 画框宽 fit 都按这张全屏画框算。
 */
import {
  ACESFilmicToneMapping,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  VSMShadowMap,
  Vector3,
  WebGLRenderer,
} from './three-bundle'
import { createFlashiesEnvironment, createFlashiesLighting, createFlashiesModel } from './models'
import {
  F3_BASE_FOV,
  F3_ENTER_MS,
  F3_HOME_CAMERA_LIFT,
  F3_HOME_FRONT_Z,
  F3_HOME_SIDE_X,
  F3_ICON_CENTERS,
  F3_ICON_Y,
  F3_LEAVE_MS,
  F3_TRANSIT_MS,
} from './timeline'

/** 三屏统一的地面高度（世界 y）：0.745 − 0.5069 = 0.238；三屏 root 的底边都落在这里。 */
export const F3_GROUND_Y = F3_ICON_CENTERS[0][1] - 0.5069
/** 定格时图标最长边占画框宽度的比例（要求 60–70%；取 65% 作 fit 目标，投影后约 67.7%）。 */
export const F3_FIT_WIDTH_RATIO = 0.65
/** transit 控制点相对相机路径中点的偏移（左右交替 ±1.6X，+0.5Y） */
export const F3_TRANSIT_SWAY_X = 1.6
export const F3_TRANSIT_CTRL_Y = 0.5
/** 入场弧线（XR 实拍同款：air = home.cam + 偏移；控制点 = 中点 + 偏移） */
export const F3_ENTER_AIR_OFFSET = [-6.2, 2.4, 2.8]
export const F3_ENTER_CTRL_OFFSET = [1.5, 0.8, 0]
/** 离场弧线（XR 实拍同款：exit = target + 偏移；控制点 = 中点 + 偏移） */
export const F3_EXIT_OFFSET = [7.2, 3.2, 8.2]
export const F3_EXIT_CTRL_OFFSET = [1.1, 0.8, 0]
/** 槽位 scene 缺省值：ui-kit 三步 demo 按 cookie → trophy → flame；真实步骤以 steps[i].scene 为准 */
const DEFAULT_SLOT_SCENES = ['cookie', 'trophy', 'flame']
const SLOT_COUNT = 3

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const lerp = (a, b, t) => a + (b - a) * t
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const quadratic3 = (a, ctrl, b, t) => {
  const u = 1 - t
  return [
    u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1],
    u * u * a[2] + 2 * u * t * ctrl[2] + t * t * b[2],
  ]
}
/** XR flashies 的缓动：t²(3−2t) */
export function f3EaseInOut(t) {

/** 0→1 backOut（只有很小过冲），供图标出场放大用。 */
function easeOutBack(t: number): number { const c = 1.70158; const u = clamp01(t) - 1; return 1 + (c + 1) * u * u * u + c * u * u }
  return t * t * (3 - 2 * t)
}

/** 旧默认中心：x/z 取 F3_ICON_CENTERS，y 统一用 F3_ICON_Y（共享舞台的 root 中心会被 fit 到 ≈0.753） */
const DEFAULT_CENTERS = F3_ICON_CENTERS.map((p) => [p[0], F3_ICON_Y, p[2]])

/**
 * 全屏画框（同为画框宽/高）下的 fit 度量：
 *   visibleWidth 是 home 机位距离处、透视相机可见的世界宽度（fov 是竖直视场角）；
 *   targetSize = 65% × visibleWidth，作为每个 root 的最大边世界尺寸。
 */
export function f3StageMetrics(width, height) {
  const w = Math.max(1, Number(width) || 375)
  const h = Math.max(1, Number(height) || 667)
  const aspect = w / h
  const dist = Math.hypot(F3_HOME_SIDE_X, F3_HOME_CAMERA_LIFT, F3_HOME_FRONT_Z)
  const visibleHeight = 2 * dist * Math.tan((F3_BASE_FOV * Math.PI) / 360)
  const visibleWidth = visibleHeight * aspect
  return { width: w, height: h, aspect, dist, visibleHeight, visibleWidth, targetSize: F3_FIT_WIDTH_RATIO * visibleWidth }
}

/** 第 i 屏的 home 机位：相对该屏 root 中心（centers[i]），side ±2.3 / lift .55 / front 3.4，目标 = root 下方 F3_ICON_Y。 */
export function f3HomePose(i, centers = DEFAULT_CENTERS) {
  const c = centers[i] || centers[centers.length - 1] || DEFAULT_CENTERS[0]
  const side = (i % 2 === 0 ? 1 : -1) * F3_HOME_SIDE_X
  return {
    cam: [c[0] + side, c[1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, c[2] + F3_HOME_FRONT_Z],
    target: [c[0], c[1] - F3_ICON_Y, c[2]],
  }
}

/** 入场：从 home 左上后方空中沿弧线推到 home（fixed target），e 0→1（已 eased）。 */
export function f3EnterPose(i, e, centers = DEFAULT_CENTERS) {
  const home = f3HomePose(i, centers)
  const air = [
    home.cam[0] + F3_ENTER_AIR_OFFSET[0],
    home.cam[1] + F3_ENTER_AIR_OFFSET[1],
    home.cam[2] + F3_ENTER_AIR_OFFSET[2],
  ]
  const mid = [(air[0] + home.cam[0]) / 2, (air[1] + home.cam[1]) / 2, (air[2] + home.cam[2]) / 2]
  const ctrl = [
    mid[0] + F3_ENTER_CTRL_OFFSET[0],
    mid[1] + F3_ENTER_CTRL_OFFSET[1],
    mid[2] + F3_ENTER_CTRL_OFFSET[2],
  ]
  return { cam: quadratic3(air, ctrl, home.cam, e), target: home.target.slice() }
}

/** 转场：home(i) → home(i+1)，控制点交替 ±1.6X / +0.5Y，target 线性插值；e 0→1（已 eased）。 */
export function f3TransitPose(i, e, centers = DEFAULT_CENTERS) {
  const from = f3HomePose(i, centers)
  const to = f3HomePose(i + 1, centers)
  const mid = [0, 1, 2].map((k) => (from.cam[k] + to.cam[k]) / 2)
  const sign = i % 2 === 0 ? -1 : 1
  const ctrl = [mid[0] + sign * F3_TRANSIT_SWAY_X, mid[1] + F3_TRANSIT_CTRL_Y, mid[2]]
  return {
    cam: quadratic3(from.cam, ctrl, to.cam, e),
    target: lerp3(from.target, to.target, e),
  }
}

/** 离场：从 home 经右上高位远离（exit = target + [7.2, 3.2, 8.2]），target 固定；e 0→1（已 eased）。 */
export function f3ExitPose(i, e, centers = DEFAULT_CENTERS) {
  const home = f3HomePose(i, centers)
  const exit = [
    home.target[0] + F3_EXIT_OFFSET[0],
    home.target[1] + F3_EXIT_OFFSET[1],
    home.target[2] + F3_EXIT_OFFSET[2],
  ]
  const mid = [0, 1, 2].map((k) => (home.cam[k] + exit[k]) / 2)
  const ctrl = [0, 1, 2].map((k) => mid[k] + F3_EXIT_CTRL_OFFSET[k])
  return { cam: quadratic3(home.cam, ctrl, exit, e), target: home.target.slice() }
}

function normalizeScenes(stepScenes) {
  const out = []
  for (let i = 0; i < SLOT_COUNT; i++) {
    const raw = stepScenes && stepScenes[i] ? String(stepScenes[i]) : DEFAULT_SLOT_SCENES[i]
    out.push(raw === 'trophy' || raw === 'flame' ? raw : 'cookie')
  }
  return out
}

/**
 * 创建共享全屏舞台。返回：
 *   · setStep(index, phase, startMs)：阶段切换（enter / ui-in / hold / transit / leave）；
 *   · renderAt(nowMs)：每帧渲染（相机 + 模型 update + 灯光）；
 *   · debug()：只读状态（验收脚本核对 root 落点 / 画框比例用）；
 *   · dispose()：释放三个模型、环境贴图与 renderer（不碰 canvas 的 DOM 节点）。
 */
export function createSharedThreeStage(canvas, gl, width, height, dpr, stepScenes) {
  const w = Math.max(1, Number(width) || 375)
  const h = Math.max(1, Number(height) || 667)
  const pixelRatio = Math.max(1, Number(dpr) || 2)

  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(w, h, false)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = VSMShadowMap
  /** 透明底：背景色由外层 view 提供，不能在这里清成不透明（见文件头平台陷阱） */
  renderer.setClearColor(0x000000, 0)

  const scene = new Scene()
  scene.background = null
  const environment = createFlashiesEnvironment(renderer)
  scene.environment = environment

  const scenes = normalizeScenes(stepScenes)
  const metrics = f3StageMetrics(w, h)
  const slots = []
  for (let i = 0; i < SLOT_COUNT; i++) {
    const model = createFlashiesModel(scenes[i], { shadow: 'ground' })
    const longest = Math.max(model.bounds.width, model.bounds.height, 1)
    const scale = metrics.targetSize / longest
    const rootY = F3_GROUND_Y + (model.bounds.height / 2) * scale
    const anchor = F3_ICON_CENTERS[i] || F3_ICON_CENTERS[0]
    model.root.position.set(anchor[0], rootY, anchor[2])
    model.root.scale.setScalar(scale)
    scene.add(model.root)
    slots.push({ model, scale, rootY, center: [anchor[0], rootY, anchor[2]] })
  }
  const centers = slots.map((slot) => slot.center)

  const lighting = createFlashiesLighting()
  scene.add(lighting.group)

  const camera = new PerspectiveCamera(F3_BASE_FOV, w / h, 0.05, 80)
  camera.position.set(centers[0][0] + F3_HOME_SIDE_X, centers[0][1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, centers[0][2] + F3_HOME_FRONT_Z)
  camera.lookAt(centers[0][0], centers[0][1] - F3_ICON_Y, centers[0][2])
  camera.updateMatrixWorld(true)

  const look = new Vector3()

  let index = 0
  let phase = 'enter'
  let phaseStart = Date.now()
  let startedAt = null
  let disposed = false
  let lastPose = null

  /**
   * 只显示当前屏（transit 时同时保留旧屏与新屏）：与 XR 的 iconShown 口径一致。
   * 不隐藏的话，enter 从空中高位俯冲时会看见后面两屏的图标（trophy / flame）排在背景里。
   */
  function applyVisibility() {
    for (let k = 0; k < slots.length; k++) {
      slots[k].model.root.visible = k === index || (phase === 'transit' && k === index + 1)
    }
  }
  applyVisibility()

  function setStep(nextIndex, nextPhase, startMs) {
    if (disposed) return
    index = Math.max(0, Math.min(SLOT_COUNT - 1, Number(nextIndex) || 0))
    phase = nextPhase || 'hold'
    phaseStart = Number.isFinite(Number(startMs)) ? Number(startMs) : Date.now()
    if (startedAt == null) startedAt = phaseStart
    applyVisibility()
  }

  function renderAt(nowMs) {
    if (disposed) return
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now()
    const elapsed = Math.max(0, now - phaseStart)
    const modelTime = startedAt == null ? 0 : Math.max(0, now - startedAt) / 1000
    const i = index

    let pose
    let exitProgress = 0
    let center = centers[i]

    if (phase === 'enter') {
      const e = f3EaseInOut(clamp01(elapsed / F3_ENTER_MS))
      pose = f3EnterPose(i, e, centers)
    } else if (phase === 'transit') {
      const e = f3EaseInOut(clamp01(elapsed / F3_TRANSIT_MS))
      pose = f3TransitPose(i, e, centers)
      center = lerp3(centers[i], centers[Math.min(SLOT_COUNT - 1, i + 1)], e)
    } else if (phase === 'leave') {
      const e = f3EaseInOut(clamp01(elapsed / F3_LEAVE_MS))
      pose = f3ExitPose(i, e, centers)
      exitProgress = e
    } else {
      // ui-in / hold / idle：定格 home
      pose = f3HomePose(i, centers)
    }

    // 出场/离场：新图标在 transit 中 0.86→1 放大，首屏 enter 同样 0.86→1；leave 时 1→0.86 收拢淡出
    const scaleE = phase === 'enter' ? clamp01(elapsed / F3_ENTER_MS) : phase === 'transit' ? clamp01(elapsed / F3_TRANSIT_MS) : phase === 'leave' ? clamp01(elapsed / F3_LEAVE_MS) : 1
    for (let k = 0; k < slots.length; k++) {
      let sf = 1
      if (phase === 'enter' && k === i) sf = 0.86 + 0.14 * easeOutBack(scaleE)
      else if (phase === 'transit' && k === i + 1) sf = 0.86 + 0.14 * easeOutBack(scaleE)
      else if (phase === 'leave' && k === i) sf = 1 - 0.14 * f3EaseInOut(scaleE)
      slots[k].model.root.scale.setScalar(slots[k].scale * sf)
    }

    // 模型只做内部动画；退出淡出只发生在 leave
    for (let k = 0; k < slots.length; k++) {
      try { slots[k].model.update(modelTime, exitProgress) } catch (e) { /* 单帧动画失败不拖垮整场 */ }
    }

    // 灯光整组跟随当前图标（transit 时在两屏中心之间插值），主光 target 是 group 子节点会一起走
    lighting.group.position.set(center[0], center[1], center[2])

    camera.position.set(pose.cam[0], pose.cam[1], pose.cam[2])
    look.set(pose.target[0], pose.target[1], pose.target[2])
    camera.lookAt(look)
    lastPose = pose

    renderer.render(scene, camera)
  }

  function debug() {
    return {
      width: w,
      height: h,
      aspect: metrics.aspect,
      targetSize: metrics.targetSize,
      groundY: F3_GROUND_Y,
      index,
      phase,
      cam: lastPose ? lastPose.cam : null,
      target: lastPose ? lastPose.target : null,
      scenes,
      slots: slots.map((slot, k) => ({
        scene: scenes[k],
        center: slot.center,
        scale: slot.scale,
        bounds: { width: slot.model.bounds.width, height: slot.model.bounds.height, depth: slot.model.bounds.depth },
      })),
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const slot of slots) { try { slot.model.dispose() } catch (e) { /* best-effort */ } }
    try { lighting.key?.shadow?.map?.dispose?.() } catch (e) { /* best-effort */ }
    try { scene.environment?.dispose?.() } catch (e) { /* best-effort */ }
    /** r162 的 renderer.dispose() 会走 WebGLAnimation.stop() 读 self.cancelAnimationFrame（小程序没有 self）；
     *  与旧独立舞台一样直接丢上下文，整段 try 住。 */
    try { renderer.dispose() } catch (e) { /* best-effort */ }
    try { renderer.forceContextLoss?.() } catch (e) { /* best-effort */ }
  }

  return { setStep, renderAt, debug, dispose }
}
