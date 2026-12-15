// @ts-nocheck -- vendored three.js build is JS-only; this module is the cookie scene sibling of trophy3d-model.ts.
/**
 * ⭐ 饼干到账 · 3D 饼干（flow-modal 的 `cookie` step）——与 XR 当前 cookie.glb 同形的程序化重建。
 *
 * 基准：components/flashies/assets/cookie.glb（不能 runtime 加载 GLB；这里按它的顶点/分段/材质参数重建）。
 *   · 饼身：48 段极角 × 20 段纬度（顶底极点 + 48×19 环）的极坐标扁球——GLB 饼身 914 顶点 / 1824 三角；
 *     轮廓按 48 段等角取极径，厚度 ±54、幂次 0.62 与低频起伏同 GLB。
 *   · 巧克力豆：正反各 10 颗，SphereGeometry(1, 12, 8) + 正弦噪声（117 顶点/颗）；位置、朝向、缩放与 GLB 节点矩阵一致。
 *   · 材质：饼身 MeshPhysical 0xd09756 / roughness .62 / clearcoat .03；豆 0x5d3c29(.5) 与 0x6f4932(.52)。
 *   · 尺寸：整体包围盒归一化到高 434.656（= 旧程序化模型高度，共享舞台 fit 不变），root 原点＝包围盒中心。
 *   · 动画：从 t=0 起绕 Y 轴匀速 1.05 rad/s 自转（无弹入缩放）；exitProgress 只做材质淡出。
 *     初始相位对齐 XR hold-1 实拍帧（该帧约在挂载后 1.36s / 转 86°，共享舞台的 hold-1 约在 1.0s）：
 *     `COOKIE3D_SPIN_PHASE = 0.44 rad`，于是挂载后约 1.03s 的定格朝向与 XR 参考帧一致。
 *   · 不烘焙地面投影：XR 的 cookie 没有地面影子（地面只给 flame）；模型不带阴影接收面。
 *
 * 两种用法（约定见 models.ts）：
 *   · `createCookie3DModel()` 只产出几何 `root` / 材质 / `update(t)`，可直接加入共享 Three.Scene；
 *   · `createCookie3DScene(...)` 是旧「独立 WebGLRenderer + 正交相机」包装（保留原签名）。
 */
import { ACESFilmicToneMapping, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, OrthographicCamera, PMREMGenerator, Quaternion, SRGBColorSpace, Scene, SphereGeometry, Vector3, WebGLRenderer } from './three-bundle'
import { RoomEnvironment } from './RoomEnvironment.js'
import type { FlashiesModel } from './models'

/** 方形视口半宽（世界单位，旧独立正交相机用） */
export const COOKIE3D_VIEW = 349
/** XR 的图标自转：从拿到场景起匀速 1.05 rad/s，无加速段 */
export const COOKIE3D_SPIN_SPEED = 1.05
/** 初始自转相位（rad）：对齐 XR hold-1 实拍帧的朝向（见文件头） */
export const COOKIE3D_SPIN_PHASE = 0.44
/** XR GLB 的饼身包围盒高度；共享舞台按它做 65% 画框 fit（三屏底边统一 groundY） */
export const COOKIE3D_TARGET_HEIGHT = 434.6560327148438

/** 48 段等角轮廓的极径（每 7.5° 一个，y 向上；首段起绕一圈，和 GLB 饼身一致） */
const COOKIE_OUTLINE = [
  278.1, 278.1, 278.1, 278.6, 279.6, 280.7, 281.3, 281.1, 280.5, 280.6, 281.8, 283.7,
  285.3, 286.5, 287.5, 288.2, 288.4, 287.4, 285.1, 282.5, 280.9, 281.2, 282.7, 284.0,
  285.1, 286.9, 288.9, 289.7, 289.0, 287.4, 285.1, 282.1, 279.2, 277.8, 278.2, 279.5,
  281.2, 282.6, 283.3, 282.9, 281.7, 279.9, 278.2, 277.0, 276.5, 276.9, 277.7, 278.3,
]

/** 饼干正面 10 颗巧克力豆：位置 / 外半径来自参考图（世界坐标）；背面 10 颗由同一组数据镜像生成 */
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
const ANGLE_SEGMENTS = 48
const LAT_SEGMENTS = 20
const P = 0.62
const TWO_PI = Math.PI * 2

const clamp01 = (v) => Math.min(1, Math.max(0, v))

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

/** 一个不规则圆球的巧克力豆几何（GLB 用 SphereGeometry(1,12,8) + 正弦扰动）：避免每颗都像圆珠 */
function makeChipGeometry(seed) {
  const geo = new SphereGeometry(1, 12, 8)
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
 * root 的原点＝静止姿态的视觉包围盒中心；root 本身不带缩放/旋转，调用方自由摆位与 fit。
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

  /** 几何先按 GLB 原始坐标建在 cookie 里，量完包围盒后再平移，使 art 原点 = 包围盒中心 */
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

  /** 原始坐标下的包围盒：之后把 cookie 平移到 -center，art 绕原点自转就是绕视觉中心 */
  root.updateMatrixWorld(true)
  const raw = measureGroup(cookie)
  cookie.position.set(-raw.center[0], -raw.center[1], -raw.center[2])
  /** 归一化到 XR 图标高度（434.656）——共享舞台的 fit/groundY 数值沿用旧口径 */
  const normalize = COOKIE3D_TARGET_HEIGHT / raw.height

  const bounds = {
    width: raw.width * normalize,
    height: raw.height * normalize,
    depth: raw.depth * normalize,
  }
  /** 旧独立正交相机看的是场景原点 → root 摆在原点（新包围盒已居中）；共享舞台不使用这个字段 */
  const legacyPosition = [0, 0, 0]

  const finishMats = [cookieMat, chipDark, chipMid]
  const setFade = (fade) => {
    const transparent = fade < 1
    for (const mat of finishMats) {
      if (mat.transparent !== transparent) mat.transparent = transparent
      mat.opacity = fade
    }
  }

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    art.scale.setScalar(normalize)
    /** XR：从拿到场景起就绕 Y 轴匀速自转（没有弹入缩放/加速段） */
    art.rotation.y = t * COOKIE3D_SPIN_SPEED + COOKIE3D_SPIN_PHASE
    /** 退场只做透明度（相机 zoom/远场由舞台负责）：模型只管材质淡出 */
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

/** 旧「独立 WebGLRenderer + 正交相机」包装：保留原签名（ui-kit 现在走 shared-stage）。 */
export function createCookie3DScene(canvas: any, gl: any, width: number, height: number, dpr: number): Cookie3DScene {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr)
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78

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
