// @ts-nocheck -- vendored three.js build is JS-only; this module is the cookie scene sibling of trophy3d-model.ts.
/**
 * ⭐ 饼干到账 · 3D 饼干（flow-modal 的 `cookie` step）。
 *
 * 参考用户 2026-12-15 的饼干图片：一圈略不规则的烤饼轮廓、暖金棕色的厚软饼身、
 * 表面嵌 10 颗深棕巧克力豆。轮廓按参考图取样（96 点），正面 / 背面各有一组巧克力豆。
 * 用 WebGL 的挤压圆饼（上半扁球 + 下半扁球）与噪声巧克力豆来呈现 3D 感，
 * 配合同一套棚灯 + 环境光的 PBR 材质、表面自阴影与真实的方向光地面投影。
 *
 * 动画：0–0.55s 从中心 backOut 放大（0.14→1，整体 0.76 缩＝主体宽 canvas 60% 内）；0.55s 后绕 Y 轴自转
 * （1.05 rad/s，0.35s 内加速），**不上下晃动**。
 *
 * 两种用法（约定见 models.ts）：
 *   · `createCookie3DModel()` 只产出几何 `root` / 材质 / `update(t)`，可直接加入任意共享 Three.Scene
 *     （root 原点＝静止姿态包围盒中心，root 自身不动；动画都在 root 内层 art 上）；
 *   · `createCookie3DScene(...)` 是旧的「独立 WebGLRenderer + 正交相机」包装（ui-kit 的独立舞台仍在用）。
 */
import { ACESFilmicToneMapping, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, OrthographicCamera, PMREMGenerator, PlaneGeometry, Quaternion, SRGBColorSpace, Scene, ShadowMaterial, SphereGeometry, VSMShadowMap, Vector3, WebGLRenderer } from './three-bundle'
import { RoomEnvironment } from './RoomEnvironment.js'
import type { FlashiesModel } from './models'

/** 方形视口半宽（世界单位） */
export const COOKIE3D_VIEW = 349
export const COOKIE3D_POP_END = 0.55
export const COOKIE3D_SPIN_SPEED = 1.05
export const COOKIE3D_SPIN_RAMP = 0.35
export const COOKIE3D_ART_SCALE = 0.76
export const COOKIE3D_SHADOW_OPACITY = 0.26

/** 参考图轮廓的 96 个极径（已按世界尺度换算，y 向上；平滑过两轮） */
const COOKIE_OUTLINE = [
  278.1, 278.1, 278.1, 278.6, 279.6, 280.7, 281.3, 281.1, 280.5, 280.6, 281.8, 283.7,
  285.3, 286.5, 287.5, 288.2, 288.4, 287.4, 285.1, 282.5, 280.9, 281.2, 282.7, 284.0,
  285.1, 286.9, 288.9, 289.7, 289.0, 287.4, 285.1, 282.1, 279.2, 277.8, 278.2, 279.5,
  281.2, 282.6, 283.3, 282.9, 281.7, 279.9, 278.2, 277.0, 276.5, 276.9, 277.7, 278.3,
  278.4, 278.1, 278.1, 278.5, 279.3, 280.4, 281.0, 280.9, 280.2, 280.1, 281.1, 283.3,
  286.0, 288.0, 288.8, 288.3, 286.8, 284.6, 282.6, 281.3, 280.8, 281.6, 283.3, 284.5,
  285.1, 286.1, 287.1, 286.5, 284.3, 282.0, 281.1, 281.8, 283.4, 285.1, 286.4, 287.1,
  287.3, 287.1, 286.5, 285.4, 284.1, 283.0, 282.0, 280.6, 279.2, 278.3, 278.1, 278.1,
]

/** 饼干正面 10 颗巧克力豆：位置 / 外半径来自参考图（世界坐标） */
const COOKIE_CHIPS = [
  { x: 198.4, y: -68.3, rx: 33.7, ry: 31.8 },
  { x: 99.2, y: 71.1, rx: 53.8, ry: 51.9 },
  { x: -228.8, y: -18.7, rx: 36.5, ry: 37.0 },
  { x: 20.1, y: -198.4, rx: 36.5, ry: 36.0 },
  { x: -126.3, y: 25.3, rx: 34.2, ry: 32.3 },
  { x: -146.9, y: -109.9, rx: 28.5, ry: 35.6 },
  { x: 50.1, y: -61.8, rx: 30.9, ry: 29.5 },
  { x: 177.3, y: 142.2, rx: 31.8, ry: 32.3 },
  { x: 35.6, y: 212.9, rx: 36.0, ry: 29.0 },
  { x: -130.5, y: 201.6, rx: 31.8, ry: 29.0 },
]

const H = 54
const ANGLE_SEGMENTS = 96
const LAT_SEGMENTS = 40
const P = 0.62
const TWO_PI = Math.PI * 2

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const backOut = (p) => { const c = 1.70158, q = p - 1; return 1 + (c + 1) * q * q * q + c * q * q }

function outlineAt(angle) {
  const u = ((angle / TWO_PI) % 1 + 1) % 1
  const pos = u * ANGLE_SEGMENTS
  const i = Math.floor(pos) % ANGLE_SEGMENTS
  const f = pos - Math.floor(pos)
  return COOKIE_OUTLINE[i] * (1 - f) + COOKIE_OUTLINE[(i + 1) % ANGLE_SEGMENTS] * f
}

/** 正 / 反面高度使用同一个扁球公式；稍微叠一点低频起伏，让烤饼不是几何体 */
function ringHeight(angle, phi) {
  const c = Math.cos(phi)
  /** 起伏只在侧面附近；极点保持光滑，否则中心会有一圈放射状折痕 */
  const lump = 1 + (0.028 * Math.sin(3 * angle + 0.6) + 0.012 * Math.sin(5 * angle - 0.8)) * Math.sin(phi)
  return Math.sign(c) * H * Math.pow(Math.abs(c), P) * lump
}

/** 用极角 θ + 纬度 φ 生成饼身：正面在 +Z，背面在 -Z（同一个圆滑边缘） */
function makeCookieGeometry() {
  const pos = []
  const idx = []
  /** 顶极点 */
  pos.push(0, 0, H)
  const ringStart = (j) => 1 + (j - 1) * ANGLE_SEGMENTS
  for (let j = 1; j < LAT_SEGMENTS; j++) {
    const phi = (Math.PI * j) / LAT_SEGMENTS
    const s = Math.sin(phi)
    for (let i = 0; i < ANGLE_SEGMENTS; i++) {
      const a = (TWO_PI * i) / ANGLE_SEGMENTS
      const r = outlineAt(a) * s
      pos.push(Math.cos(a) * r, Math.sin(a) * r, ringHeight(a, phi))
    }
  }
  /** 底极点 */
  const bottom = pos.length / 3
  pos.push(0, 0, -H)
  /** 顶台风扇 */
  for (let i = 0; i < ANGLE_SEGMENTS; i++) {
    idx.push(0, ringStart(1) + i, ringStart(1) + ((i + 1) % ANGLE_SEGMENTS))
  }
  /** 中间一圈圈四边形 → 两个三角 */
  for (let j = 1; j < LAT_SEGMENTS - 1; j++) {
    const a = ringStart(j), b = ringStart(j + 1)
    for (let i = 0; i < ANGLE_SEGMENTS; i++) {
      const ni = (i + 1) % ANGLE_SEGMENTS
      const v00 = a + i, v10 = a + ni, v01 = b + i, v11 = b + ni
      idx.push(v00, v01, v11, v00, v11, v10)
    }
  }
  /** 底台风扇 */
  const last = ringStart(LAT_SEGMENTS - 1)
  for (let i = 0; i < ANGLE_SEGMENTS; i++) {
    idx.push(bottom, last + ((i + 1) % ANGLE_SEGMENTS), last + i)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** 给定正面 (x,y) 的饼面高度（和 makeCookieGeometry 用同一公式） */
function cookieTopZ(x, y) {
  const r = Math.hypot(x, y)
  const a = Math.atan2(y, x)
  const s = Math.min(1, r / outlineAt(a))
  const phi = Math.asin(s)
  return ringHeight(a, phi)
}

/** 在饼面上方的法线（有限差分） */
function topNormal(x, y) {
  const e = 2
  const z = cookieTopZ(x, y)
  const dx = (cookieTopZ(x + e, y) - cookieTopZ(x - e, y)) / (2 * e)
  const dy = (cookieTopZ(x, y + e) - cookieTopZ(x, y - e)) / (2 * e)
  return new Vector3(-dx, -dy, 1).normalize()
}

/** 一个不规则圆球的巧克力豆几何：用几个正弦扰动做手工感，避免每颗都像圆珠 */
function makeChipGeometry(seed) {
  const geo = new SphereGeometry(1, 22, 16)
  const arr = geo.attributes.position
  for (let i = 0; i < arr.count; i++) {
    const x = arr.getX(i), y = arr.getY(i), z = arr.getZ(i)
    const a = Math.atan2(y, x)
    const n = 1 + 0.075 * Math.sin(3 * a + seed) * Math.cos(2 * z + seed) + 0.035 * Math.sin(5 * a - seed)
    arr.setXYZ(i, x * n, y * n, z * n)
  }
  geo.computeVertexNormals()
  return geo
}

/** 旧独立舞台里饼干组的偏移（= 轮廓 bbox 中心 × ART_SCALE 取反，让旧构图仍以场景原点为中心） */
const LEGACY_COOKIE_GROUP_POSITION = [0.114, -0.357, 0]

/** 用各 mesh 的 geometry.boundingBox 在 group 局部坐标里量出静止姿态的真实包围盒 */
function measureGroup(group) {
  group.updateMatrixWorld(true)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const v = new Vector3()
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return
    const geo = obj.geometry
    if (!geo.boundingBox) geo.computeBoundingBox()
    const bb = geo.boundingBox
    if (!bb) return
    for (let xi = 0; xi < 2; xi++) for (let yi = 0; yi < 2; yi++) for (let zi = 0; zi < 2; zi++) {
      v.set(xi ? bb.max.x : bb.min.x, yi ? bb.max.y : bb.min.y, zi ? bb.max.z : bb.min.z).applyMatrix4(obj.matrixWorld)
      min[0] = Math.min(min[0], v.x); min[1] = Math.min(min[1], v.y); min[2] = Math.min(min[2], v.z)
      max[0] = Math.max(max[0], v.x); max[1] = Math.max(max[1], v.y); max[2] = Math.max(max[2], v.z)
    }
  })
  return {
    min, max,
    width: max[0] - min[0], height: max[1] - min[1], depth: max[2] - min[2],
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  }
}

export interface Cookie3DModel extends FlashiesModel {}
export interface Cookie3DScene {
  /** 按入场后的秒数画一帧 */
  renderAt(t: number, exitProgress?: number): void
  /** 释放资源（组件 detach 时调用） */
  dispose(): void
}

/**
 * 只建饼干几何 + 材质 + 动画更新，不碰 renderer / camera / scene / 灯光 / 环境。
 * root 的原点＝静止姿态（t≥0.55s）的视觉包围盒中心；root 本身不带缩放/旋转，调用方可自由摆位与 fit。
 * 旧版单独渲染时把 root.position 设为 legacyPosition，即可复现原来的世界坐标。
 */
export function createCookie3DModel(): Cookie3DModel {
  const root = new Group()
  const art = new Group()
  root.add(art)

  const cookieMat = new MeshPhysicalMaterial({
    color: 0xd09756, roughness: 0.62, metalness: 0.0, clearcoat: 0.03, clearcoatRoughness: 0.65, envMapIntensity: 0.42,
  })
  const chipDark = new MeshStandardMaterial({ color: 0x5d3c29, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.42 })
  const chipMid = new MeshStandardMaterial({ color: 0x6f4932, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.42 })

  /** 几何先按参考图原始坐标建在 cookie 里，量完包围盒后再平移，使 art 原点 = 包围盒中心 */
  const cookie = new Group()
  art.add(cookie)

  const body = new Mesh(makeCookieGeometry(), cookieMat)
  body.castShadow = true
  body.receiveShadow = true
  cookie.add(body)

  const chipGeos = [makeChipGeometry(0.7), makeChipGeometry(2.1), makeChipGeometry(4.3)]
  const zAxis = new Vector3(0, 0, 1)
  const addChip = (c, side, i) => {
    const geo = chipGeos[i % chipGeos.length]
    const mat = i % 2 === 0 ? chipDark : chipMid
    const mesh = new Mesh(geo, mat)
    const rz = side > 0 ? Math.min(c.rx, c.ry) * 0.42 : Math.min(c.rx, c.ry) * 0.38
    mesh.scale.set(c.rx, c.ry, rz)
    const top = cookieTopZ(c.x, c.y)
    /** 正面法线朝 +Z；背面法线朝 -Z（用同一高度函数镜像） */
    const n = side > 0 ? topNormal(c.x, c.y) : new Vector3(topNormal(c.x, c.y).x, topNormal(c.x, c.y).y, -1).normalize()
    const qz = new Quaternion().setFromAxisAngle(zAxis, (i % 5 - 2) * 0.3)
    const qn = new Quaternion().setFromUnitVectors(zAxis, n)
    mesh.quaternion.copy(qn).multiply(qz)
    mesh.position.set(c.x, c.y, side > 0 ? top + rz * 0.24 : -top - rz * 0.24)
    mesh.castShadow = true
    mesh.receiveShadow = true
    cookie.add(mesh)
  }

  for (let i = 0; i < COOKIE_CHIPS.length; i++) addChip(COOKIE_CHIPS[i], 1, i)
  /** 背面也是同样的深色颗粒：位置镜像、大小略作变化；转到后面不会只有一张素饼 */
  for (let i = 0; i < COOKIE_CHIPS.length; i++) {
    const c = COOKIE_CHIPS[i]
    const back = { x: -c.x, y: -c.y, rx: c.rx * (i % 3 === 0 ? 0.92 : 0.96), ry: c.ry * (i % 4 === 0 ? 0.9 : 0.95) }
    /** 避免正背完全重叠；轻轻转一点，让背面看起来是自己烤的 */
    const a = 0.12
    const bx = back.x * Math.cos(a) - back.y * Math.sin(a)
    const by = back.x * Math.sin(a) + back.y * Math.cos(a)
    addChip({ x: bx, y: by, rx: back.rx, ry: back.ry }, -1, i + 3)
  }

  /** 原始坐标下的包围盒：之后把 cookie 平移到 -center，art 绕原点缩放/自转就是绕视觉中心 */
  root.updateMatrixWorld(true)
  const raw = measureGroup(cookie)
  cookie.position.set(-raw.center[0], -raw.center[1], -raw.center[2])

  const bounds = {
    width: raw.width * COOKIE3D_ART_SCALE,
    height: raw.height * COOKIE3D_ART_SCALE,
    depth: raw.depth * COOKIE3D_ART_SCALE,
  }
  const legacyPosition = [
    LEGACY_COOKIE_GROUP_POSITION[0] + raw.center[0] * COOKIE3D_ART_SCALE,
    LEGACY_COOKIE_GROUP_POSITION[1] + raw.center[1] * COOKIE3D_ART_SCALE,
    LEGACY_COOKIE_GROUP_POSITION[2] + raw.center[2] * COOKIE3D_ART_SCALE,
  ]

  /**
   * 真实 3D 投影：一块只显示阴影的 ShadowMaterial 水平地面，放在饼干下沿（旧世界 y=-297*ART_SCALE）。
   * 主光在正上方、略偏前往下打；VSMShadowMap + radius/blurSamples 做柔和边，
   * 影子贴着饼干底边、面积小、不会撑出画面；本体 + 正反面巧克力豆实时投射（旋转 / 缩放 / 退场跟着变）。
   * 地面不进 art（不随饼干自转/放大），root 局部坐标 = 旧世界坐标 - legacyPosition。
   */
  const shadowMat = new ShadowMaterial({ opacity: COOKIE3D_SHADOW_OPACITY })
  const shadowGround = new Mesh(new PlaneGeometry(760, 760), shadowMat)
  shadowGround.rotation.x = -Math.PI / 2
  shadowGround.position.set(
    -legacyPosition[0],
    -297 * COOKIE3D_ART_SCALE - legacyPosition[1],
    -legacyPosition[2],
  )
  shadowGround.receiveShadow = true
  root.add(shadowGround)

  const finishMats = [cookieMat, chipDark, chipMid]
  const setFade = (fade) => {
    const transparent = fade < 1
    for (const mat of finishMats) {
      if (mat.transparent !== transparent) mat.transparent = transparent
      mat.opacity = fade
    }
    shadowMat.opacity = COOKIE3D_SHADOW_OPACITY * fade
  }

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    const grow = clamp01(t / COOKIE3D_POP_END)
    const popped = grow < 1 ? 0.14 + 0.86 * backOut(grow) : 1
    const spinAge = Math.max(0, t - COOKIE3D_POP_END)
    art.scale.setScalar(COOKIE3D_ART_SCALE * popped)
    art.rotation.y = spinAge < COOKIE3D_SPIN_RAMP
      ? (0.5 * COOKIE3D_SPIN_SPEED * spinAge * spinAge) / COOKIE3D_SPIN_RAMP
      : COOKIE3D_SPIN_SPEED * (spinAge - COOKIE3D_SPIN_RAMP / 2)
    /** 退场只做透明度（不再用相机 zoom）：共享舞台由相机/转场负责，模型只管材质淡出 */
    setFade(1 - exit)
  }

  const dispose = () => {
    root.traverse((obj) => {
      if (!obj.isMesh) return
      try { obj.geometry?.dispose?.() } catch (e) { /* best-effort */ }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const mat of mats) { try { mat?.dispose?.() } catch (e) { /* best-effort */ } }
    })
  }

  update(0)
  return { root, bounds, legacyPosition, update, dispose }
}

/** 旧「独立 WebGLRenderer + 正交相机」包装：ui-kit 的 flashies-three 仍走这里，画面与之前一致。 */
export function createCookie3DScene(canvas: any, gl: any, width: number, height: number, dpr: number): Cookie3DScene {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr)
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = VSMShadowMap

  const scene = new Scene()
  scene.background = null

  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()

  /** 略从前上方看（about 4°）—— 既有参考图的正面感觉，也能看出厚度 */
  const camera = new OrthographicCamera(-COOKIE3D_VIEW, COOKIE3D_VIEW, COOKIE3D_VIEW, -COOKIE3D_VIEW, 1, 5000)
  camera.position.set(0, 90, 1450)
  camera.lookAt(0, 0, 0)

  const key = new DirectionalLight(0xfff1df, 2.2)
  key.position.set(0, 760, 400)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -420
  key.shadow.camera.right = 420
  key.shadow.camera.top = 420
  key.shadow.camera.bottom = -420
  key.shadow.camera.near = 100
  key.shadow.camera.far = 2200
  key.shadow.bias = -0.0008
  key.shadow.radius = 10
  key.shadow.blurSamples = 24
  scene.add(key)

  const fill = new DirectionalLight(0xffeadb, 0.72)
  fill.position.set(430, 80, 620)
  scene.add(fill)

  const rim = new DirectionalLight(0xffffff, 0.45)
  rim.position.set(80, 260, -600)
  scene.add(rim)

  const bounce = new DirectionalLight(0xffd8bc, 2.0)
  bounce.position.set(-100, -420, 520)
  scene.add(bounce)

  const model = createCookie3DModel()
  model.root.position.set(model.legacyPosition[0], model.legacyPosition[1], model.legacyPosition[2])
  scene.add(model.root)

  const renderAt = (time, exitProgress = 0) => {
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    if (exit >= 1) { renderer.clear(); return }
    camera.zoom = 1 - exit
    camera.updateProjectionMatrix()
    model.update(time)
    renderer.render(scene, camera)
  }

  return {
    renderAt,
    dispose() {
      try { model.dispose() } catch (e) { /* best-effort */ }
      try { scene.environment?.dispose?.() } catch (e) { /* best-effort */ }
      /** r162 的 renderer.dispose() 会读 self.cancelAnimationFrame；小程序没有 self，直接丢上下文 */
      try { renderer.forceContextLoss?.() } catch (e) { /* best-effort */ }
    },
  }
}
