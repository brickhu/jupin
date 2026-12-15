// @ts-nocheck -- vendored three.js is JS-only; this module owns the shared Scene / PerspectiveCamera / WebGLRenderer.
/**
 * flashies-three 的共享全屏舞台：**一个 Scene + 一台透视相机 + 一个全屏 WebGLRenderer**。
 *
 * ── 命令式生命周期（由 index.ts 的 show/translate/hide 驱动）──────────────────
 *   · show(view)：给第 0 个槽位建（或复用）该 scene 的模型，摆到 home(0)，从空中入场 enter（380ms）；
 *   · translate(view)：给下一个槽位（序号 +1）准备该 scene 的模型，做 home(i) → home(i+1) 的 transit（360ms）；
 *     转场结束由 index.ts 调 settle('ui-in')，把 current 切到新槽位、旧槽位模型回到池里（隐藏）；
 *   · hide()：从当前 home 走 leave（420ms）离场；
 *   · settle(phase, now)：enter 结束 → ui-in → hold 的阶段切换（相机姿态不变，只切阶段/可见性）；
 *   · renderAt(nowMs)：每帧渲染（相机 + 模型 update + 灯光）；debug() 只读状态；dispose() 释放全部模型与 renderer。
 * 组件自己不持有 steps[] / 总步数 / 下一步是谁：槽位序号就是「本次 show 之后的第几个 view」。
 *
 * ── 空间 ─────────────────────────────────────────────────────────────────────
 * 第 i 个槽位的锚点沿用旧三屏的纵深序列：x = 0.9i、z = −5.5i（前三个与 F3_ICON_CENTERS 的 x/z 完全一致；
 * 之后按同一步距继续向纵深延伸，所以任意长度的 view 序列都能沿用同一套机位公式）。
 * 每个槽位按 `view.scene` 建 cookie / trophy / flame 的 root（`createFlashiesModel`），
 * 三屏的底边统一落在 F3_GROUND_Y（= F3_ICON_CENTERS[0].y − 0.5069 = 0.238）这张水平面上：
 *   `scale = 0.65 × 2 × dist × tan(fov/2) × aspect / max(bounds.width, bounds.height)`
 *   `root.position.y = F3_GROUND_Y + bounds.height / 2 × scale`
 * 于是屏上最大边 ≈ 画框宽的 68%（要求 60–70%），中心在画框中心上方 ≈ 22%（实拍约 22.7%）。
 * 旧的 F3_VISUAL_X / F3_VISUAL_LIFT 是给 GLB 做「视觉中心 / 底面」补偿的；新模型已把 root 原点
 * 规整到包围盒中心，再叠加旧偏移会让三屏底边离开同一 groundY，所以这里不用它们。
 *
 * ── 机位（与 timeline.ts 的常量一致）──────────────────────────────────────────
 *  · home：相对当前 root 中心，相机在 (side = ±2.3, lift = 0.55, front = 3.4)，瞄准 root 下方 F3_ICON_Y；
 *    i 为偶数时 side=+2.3（右前）、i 为奇数时 side=−2.3（左前）。
 *  · enter（F3_ENTER_MS=380）：从空中高位（home.cam + [-6.2, +2.4, +2.8]）沿二次贝塞尔推到 home，
 *    控制点在路径中点 + [1.5, 0.8, 0]。
 *  · ui-in（F3_UI_FADE_MS，UI 由 ui.ts 淡入）/ hold：定格 home。
 *  · transit（F3_TRANSIT_MS=360）：home(i) → home(i+1)，目标线性插值，控制点在相机中点 +（±1.6, +0.5, 0），
 *    左右交替。
 *  · leave（F3_LEAVE_MS=420）：经右上高位（target + [7.2, 3.2, 8.2]）远离，控制点在中点 + [1.1, 0.8, 0]；
 *    模型按 exitProgress 淡出。
 *  所有进度都先过 easeInOut(t) = t²(3−2t)。
 *
 * ── 模型池 ───────────────────────────────────────────────────────────────────
 * 模型创建（几何/材质/粒子贴图）很贵，所以按 scene 缓存：current 与 incoming 各占一个 inUse 模型；
 * 转场完成后旧模型回到池里（root.visible=false），下一屏同 scene 时直接复用；只有「当前 scene 被连续复用」
 * 才多建一个同 kind 实例。dispose() 统一释放。
 *
 * ── 驱动方式 ─────────────────────────────────────────────────────────────────
 * index.ts 的阶段状态机只在阶段切换时调 show / translate / settle / hide；
 * 每帧调用 `renderAt(nowMs)`（同一个 Date.now() 时钟）。模型自身的 `update(t, exitProgress)`
 * 只负责自转/粒子/材质淡出，root 的摆放、灯光跟随与相机都由本模块负责。
 *
 * ── 画布层级与背景色（真机兼容） ─────────────────────────────────────────────
 * 3D 舞台独占一个 WebGL canvas（#f3c）；HUD 是另一张 <canvas type="2d">（#f3ui）直画（见 ui.ts）。
 * ⚠️ 此前 HUD 也是 WebGL canvas 时，真机上第二个 getContext('webgl') 可能拿不到上下文（HUD 永远不出现、
 *    overlay 留在屏上像黑屏）⇒ **不要再给 HUD 加第二个 WebGL 上下文**。
 * 本机微信开发者工具实测：两张 canvas 叠放时 #f3c（3D）仍可能画在 #f3ui（HUD）之上，DOM 顺序 /
 * z-index / transform 改不了（早期方块 #f3c 只盖住上半屏，所以没暴露）。
 * ⇒ 3D canvas 必须保持透明（clear alpha 0），让下方 HUD canvas 透出来；主题底色由外层 view 的
 *   `background:{{bg}}` 提供，enter / transit / leave 的颜色 tween 也由 index.ts 逐帧 setData 驱动。
 *   整屏 bglight 径向光层是外层 view 里的一张普通 <image>（flashies-bglight.png，垫在两张 canvas
 *   下面，opacity 跟底色 alpha 同步）——不要把它塞进 3D canvas：3D 在最上层，会把 HUD 盖住。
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
/** 槽位纵深步距：第 i 个槽位锚点 x = 0.9i、z = −5.5i（前三个与 F3_ICON_CENTERS 的 x/z 对齐） */
export const F3_ANCHOR_STEP_X = 0.9
export const F3_ANCHOR_STEP_Z = -5.5
/** transit 控制点相对相机路径中点的偏移（左右交替 ±1.6X，+0.5Y） */
export const F3_TRANSIT_SWAY_X = 1.6
export const F3_TRANSIT_CTRL_Y = 0.5
/** 入场弧线（air = home.cam + 偏移；控制点 = 中点 + 偏移） */
export const F3_ENTER_AIR_OFFSET = [-6.2, 2.4, 2.8]
export const F3_ENTER_CTRL_OFFSET = [1.5, 0.8, 0]
/** 离场弧线（exit = target + 偏移；控制点 = 中点 + 偏移） */
export const F3_EXIT_OFFSET = [7.2, 9.5, 8.2]
export const F3_EXIT_CTRL_OFFSET = [1.1, 2.8, 0]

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
/** 缓动：t²(3−2t) */
export function f3EaseInOut(t) {
  return t * t * (3 - 2 * t)
}

/** 第 i 个槽位的锚点（x / z）：前三个与 F3_ICON_CENTERS 一致，之后按同一步距向纵深延伸 */
export function f3SlotAnchor(index) {
  const i = Math.max(0, Number(index) || 0)
  return { x: F3_ANCHOR_STEP_X * i, z: F3_ANCHOR_STEP_Z * i || 0 }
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

/** view.scene → 固定三种 scene 之一（未知/缺省回落 cookie；index 已先校验并上报 failed） */
function sceneKindOf(view) {
  const s = String((view && view.scene) || '')
  return s === 'trophy' || s === 'flame' ? s : 'cookie'
}

/**
 * 创建共享全屏舞台（模型按需建、按 scene 复用）。
 * 返回：
 *   · show(view)、translate(view)、hide()：命令式生命周期入口，返回该阶段时钟起点 ms；
 *   · settle(phase, now?)：enter → ui-in → hold / transit 结束切到新槽位；
 *   · renderAt(nowMs)：每帧渲染（相机 + 模型 update + 灯光）；
 *   · debug()：只读状态（验收脚本核对阶段 / 槽位 / 相机用）；
 *   · dispose()：释放所有模型、环境贴图与 renderer（不碰 canvas 的 DOM 节点）。
 */
export function createSharedThreeStage(canvas, gl, width, height, dpr) {
  const w = Math.max(1, Number(width) || 375)
  const h = Math.max(1, Number(height) || 667)
  const pixelRatio = Math.max(1, Number(dpr) || 2)

  /** preserveDrawingBuffer:false（默认）：舞台每帧都重绘，真机不需要保留绘制缓冲（省显存/带宽） */
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true })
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

  const metrics = f3StageMetrics(w, h)
  const lighting = createFlashiesLighting()
  scene.add(lighting.group)

  const camera = new PerspectiveCamera(F3_BASE_FOV, w / h, 0.05, 80)
  const look = new Vector3()

  /** 模型池：{kind, model, inUse}；current / incoming 通过 inUse 占用，其余隐藏复用 */
  const pool = []
  /** 按槽位序号（= 本次 show 后的第几个 view）记 root 中心；f3HomePose/f3TransitPose/f3ExitPose 共用 */
  const centers = []
  /** debug：本次流程各槽位的 scene 名 */
  let sceneByAnchor = []
  /** 当前槽位 / 转场目标槽位：{kind, entry, anchor, center, scale, rootY} */
  let current = null
  let incoming = null
  let phase = 'enter'
  let phaseStart = Date.now()
  let startedAt = null
  let disposed = false
  let lastPose = null

  function acquireEntry(kind) {
    for (const entry of pool) {
      if (entry.kind === kind && !entry.inUse) { entry.inUse = true; return entry }
    }
    const model = createFlashiesModel(kind)
    const entry = { kind, model, inUse: true }
    pool.push(entry)
    scene.add(model.root)
    return entry
  }

  function slotFor(kind, anchor) {
    const entry = acquireEntry(kind)
    const model = entry.model
    const longest = Math.max(model.bounds.width, model.bounds.height, 1)
    const scale = metrics.targetSize / longest
    const rootY = F3_GROUND_Y + (model.bounds.height / 2) * scale
    const pos = f3SlotAnchor(anchor)
    model.root.position.set(pos.x, rootY, pos.z)
    model.root.scale.setScalar(scale)
    model.root.visible = false
    const center = [pos.x, rootY, pos.z]
    centers[anchor] = center
    sceneByAnchor[anchor] = kind
    return { kind, entry, anchor, center, scale, rootY }
  }

  function releaseSlot(slot) {
    if (!slot) return
    slot.entry.inUse = false
    slot.entry.model.root.visible = false
  }

  /** 只显示当前屏（transit 时同时保留旧屏与新屏）：与旧版槽位显隐口径一致。 */
  function applyVisibility() {
    for (const entry of pool) {
      const visible = !!((current && entry === current.entry) || (phase === 'transit' && incoming && entry === incoming.entry))
      entry.model.root.visible = visible
    }
  }

  /** 开始一屏新流程：槽位从 0 开始，enter 从空中入场；返回阶段时钟起点（模型建好后） */
  function show(view) {
    if (disposed) return Date.now()
    releaseSlot(current)
    releaseSlot(incoming)
    current = null
    incoming = null
    centers.length = 0
    sceneByAnchor = []
    current = slotFor(sceneKindOf(view), 0)
    phase = 'enter'
    phaseStart = Date.now()
    startedAt = phaseStart
    applyVisibility()
    try { current.entry.model.update(0, 1) } catch (e) { /* 单帧动画失败不拖垮整场 */ }
    return phaseStart
  }

  /** 换到下一屏：新槽位序号 = 当前 + 1；返回 transit 时钟起点（模型建好后） */
  function translate(view) {
    if (disposed || !current) return Date.now()
    if (incoming) { releaseSlot(incoming); incoming = null }
    incoming = slotFor(sceneKindOf(view), current.anchor + 1)
    phase = 'transit'
    phaseStart = Date.now()
    applyVisibility()
    return phaseStart
  }

  /** transit 结束 → 把 current 切到 incoming（旧模型回池）；或 enter / ui-in / hold 之间切阶段 */
  function settle(nextPhase, nowMs) {
    if (disposed) return Date.now()
    if (incoming) {
      releaseSlot(current)
      current = incoming
      incoming = null
    }
    phase = nextPhase || 'hold'
    phaseStart = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now()
    applyVisibility()
    return phaseStart
  }

  /** 离场：从当前屏 home 走 leave；转场中途 hide 则先落到新屏再离场 */
  function hide() {
    if (disposed || !current) return Date.now()
    if (incoming) {
      releaseSlot(current)
      current = incoming
      incoming = null
    }
    phase = 'leave'
    phaseStart = Date.now()
    applyVisibility()
    return phaseStart
  }

  function renderAt(nowMs) {
    if (disposed || !current) return
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now()
    const elapsed = Math.max(0, now - phaseStart)
    const modelTime = startedAt == null ? 0 : Math.max(0, now - startedAt) / 1000
    const ci = current.anchor

    let pose
    let exitCurrent = 0
    let exitIncoming = 0
    let center = current.center
    let transitBlur = 0

    if (phase === 'enter') {
      const e = f3EaseInOut(clamp01(elapsed / F3_ENTER_MS))
      exitCurrent = 1 - e
      pose = f3EnterPose(ci, e, centers)
    } else if (phase === 'transit' && incoming) {
      const lin = clamp01(elapsed / F3_TRANSIT_MS)
      const e = f3EaseInOut(lin)
      exitCurrent = 1 - e
      exitIncoming = 1 - e
      transitBlur = Math.sin(Math.PI * lin) * 2.4
      pose = f3TransitPose(ci, e, centers)
      center = lerp3(current.center, incoming.center, e)
    } else if (phase === 'leave') {
      const e = f3EaseInOut(clamp01(elapsed / F3_LEAVE_MS))
      exitCurrent = e
      pose = f3ExitPose(ci, e, centers)
    } else {
      // ui-in / hold：定格 home
      pose = f3HomePose(ci, centers)
    }

    // 元素透明度规则与步骤无关：出现 0→1、转场交叉淡出、离场 1→0（与迁移前同一公式）
    try {
      if (phase === 'transit' && incoming) {
        current.entry.model.update(modelTime, exitCurrent)
        incoming.entry.model.update(modelTime, exitIncoming)
      } else {
        current.entry.model.update(modelTime, exitCurrent)
      }
    } catch (e) { /* 单帧动画失败不拖垮整场 */ }
    // 机位 A→B 过渡时给全屏 3D 画布加轻微 rack-focus 模糊（中段峰值 2.4px）
    try { if (canvas && canvas.style) canvas.style.filter = transitBlur > 0.01 ? `blur(${transitBlur.toFixed(2)}px)` : '' } catch (e) { /* 某些基础库 canvas.style 不可写 */ }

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
      phase,
      phaseStart,
      index: current ? current.anchor : -1,
      scene: current ? current.kind : '',
      fromIndex: phase === 'transit' && current ? current.anchor : -1,
      toIndex: phase === 'transit' && incoming ? incoming.anchor : -1,
      scenes: sceneByAnchor.slice(),
      slots: sceneByAnchor
        .map((kind, k) => (centers[k] ? { scene: kind, center: centers[k] } : null))
        .filter(Boolean),
      cam: lastPose ? lastPose.cam : null,
      target: lastPose ? lastPose.target : null,
      pool: pool.map((e) => ({ kind: e.kind, inUse: e.inUse })),
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const entry of pool) { try { entry.model.dispose() } catch (e) { /* best-effort */ } }
    pool.length = 0
    current = null
    incoming = null
    try { lighting.key?.shadow?.map?.dispose?.() } catch (e) { /* best-effort */ }
    try { scene.environment?.dispose?.() } catch (e) { /* best-effort */ }
    /** r162 的 renderer.dispose() 会走 WebGLAnimation.stop() 读 self.cancelAnimationFrame（小程序没有 self）；
     *  与旧独立舞台一样直接丢上下文，整段 try 住。 */
    try { renderer.dispose() } catch (e) { /* best-effort */ }
    try { renderer.forceContextLoss?.() } catch (e) { /* best-effort */ }
  }

  return { show, translate, settle, hide, renderAt, debug, dispose }
}
