// @ts-nocheck -- vendored three.js build is JS-only; this module keeps the scene code close to the WebGL preview.
/**
 * ⭐ 排名提示 · 3D 奖杯（WebGL / three.js）。
 *
 * 全部是代码生成的三维几何：杯身 / 颈圈 / 底座是 LatheGeometry，双耳是 TorusGeometry，
 * 五角星是带大圆角 + 厚倒角的 ExtrudeGeometry。这里不碰 wx.*。
 *
 * 世界坐标沿用设计稿的 698×682 像素坐标（x 向右、y 向上、z 朝观众），
 * 旧独立相机从前下方约 9° 仰视（能看到米色杯底），按 min(画布宽,高) 自适应。
 *
 * 两种用法（约定见 models.ts）：
 *   · `createTrophy3DModel()` 只产出几何 `root` / 材质 / `update(t)`，可加入共享 Three.Scene；
 *     root 原点＝静止姿态包围盒中心，默认带一块水平地面软影（共享透视舞台用），
 *     也可传 `{ shadow: 'billboard' }` 复现旧独立舞台的竖直面片影；
 *   · `createTrophy3DScene(...)` 是旧的「独立 WebGLRenderer + 正交相机」包装（ui-kit 仍在用）。
 *
 * ⚠️ 实测微信开发者工具的 Canvas#getContext 只接受 'webgl'（不接受 'webgl2'），
 *    所以 vendor 用 Three.js **r162**（最后一个仍支持 WebGL1 的版本）；别再升到 r163+。
 */
import { ACESFilmicToneMapping, CircleGeometry, DirectionalLight, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OrthographicCamera, PCFShadowMap, PMREMGenerator, PlaneGeometry, SRGBColorSpace, Scene, ShaderMaterial, Shape, ShapeGeometry, SplineCurve, TorusGeometry, Vector2, Vector3, WebGLRenderer } from './three-bundle'
import { RoomEnvironment } from './RoomEnvironment.js'
import type { FlashiesModel } from './models'

/** 相机方形视口的半宽（世界单位） */
export const TROPHY3D_VIEW = 349
/** 中心放大出现：0→0.55s */
export const TROPHY3D_POP_END = 0.55
/** 0.55s 后绕 Y 轴自转；0.35s 内从 0 加速到 1.05 rad/s */
export const TROPHY3D_SPIN_SPEED = 1.05
export const TROPHY3D_SPIN_RAMP = 0.35
/** 奖杯和周围星星统一缩到 0.82；缩放中心以上下居中为准 */
export const TROPHY3D_ART_SCALE = 0.82
/** 旧独立舞台里奖杯组的 y 偏移（固定）；只用于推导 legacyPosition */
export const TROPHY3D_CENTER_Y = -18.4
/** 0.55s 之后不做上下晃动；地面投影保留并随放大同步出现 */
export const TROPHY3D_SHADOW_OPACITY = 0.38

const W = 698
const H = 682
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const backOut = (p) => { const c = 1.70158, q = p - 1; return 1 + (c + 1) * q * q * q + c * q * q }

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

export interface Trophy3DModelOptions {
  /**
   * 地面投影：
   *   · 'ground'（默认）水平椭圆软影，贴在底部水平面下方——给共享 PerspectiveCamera 舞台用；
   *   · 'billboard' 旧正交相机下的竖直渐变面片（z=-300）——旧独立舞台保持原构图；
   *   · 'none' 不建（由调用方自己在统一 groundY 上铺影子）。
   */
  shadow?: 'ground' | 'billboard' | 'none'
}

export interface Trophy3DModel extends FlashiesModel {
  shadowMode: 'ground' | 'billboard' | 'none'
}

export interface Trophy3DScene {
  /** 按入场后的秒数画一帧 */
  renderAt(t: number, exitProgress?: number): void
  /** 释放 WebGL 资源（组件 detach 时调用） */
  dispose(): void
}

export function createTrophy3DModel(options: Trophy3DModelOptions = {}): Trophy3DModel {
  const shadowMode = options.shadow || 'ground'
  const root = new Group()
  const art = new Group()
  root.add(art)

  /** 几何先按 698×682 设计稿原始坐标建在 trophy 里，量完包围盒后再平移，使 art 原点 = 包围盒中心 */
  const trophy = new Group()
  art.add(trophy)

  const orange = new MeshPhysicalMaterial({ color: 0xdd7a43, roughness: 0.55, metalness: 0.0, clearcoat: 0.16, clearcoatRoughness: 0.5, envMapIntensity: 0.42 })
  const yellow = new MeshPhysicalMaterial({ color: 0xe4c736, roughness: 0.56, metalness: 0.0, clearcoat: 0.20, clearcoatRoughness: 0.45, envMapIntensity: 0.42 })
  const paleYellow = new MeshPhysicalMaterial({ color: 0xebd243, roughness: 0.52, metalness: 0.0, clearcoat: 0.22, clearcoatRoughness: 0.45, envMapIntensity: 0.42 })
  const baseYellow = new MeshPhysicalMaterial({ color: 0xe4c333, roughness: 0.48, metalness: 0.0, clearcoat: 0.22, clearcoatRoughness: 0.48, envMapIntensity: 0.42 })
  const beige = new MeshStandardMaterial({ color: 0xe0c2a8, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.42 })
  const finishMats = [orange, yellow, paleYellow, baseYellow, beige]

  function smoothProfile(points, samples = 130) {
    const curve = new SplineCurve(points.map(([r, y]) => new Vector2(r, y)))
    return curve.getPoints(samples).map((p) => new Vector2(Math.max(0, p.x), p.y))
  }

  // Orange cup: bowl tapers to neck, ends in the lip that caps the yellow base.
  const NECK_EXTRA = 18
  const cupPoints = [
    [0, -100], [55, -98], [78, -93], [108, -86], [115, -78], [110, -69],
    [94, -60], [76, -53], [72, -43], [73, -34], [83, -24], [110, -10],
    [138, 4], [158, 21], [164, 42], [163, 80], [163, 120], [162, 165],
    [161, 205], [157, 237], [149, 258], [132, 274], [103, 285], [62, 291], [0, 294],
  ].map(([r, y]) => [r, y <= -20 ? y - NECK_EXTRA : y])
  const cupGeo = new LatheGeometry(smoothProfile(cupPoints), 112)
  const cup = new Mesh(cupGeo, orange)
  cup.castShadow = true
  cup.receiveShadow = true
  trophy.add(cup)

  // Two round tube handles, centred on the sides of the cup (most of the inner half hides in the bowl).
  for (const sx of [-1, 1]) {
    const hgeo = new TorusGeometry(80, 20, 40, 112)
    const hm = new Mesh(hgeo, yellow)
    hm.position.set(sx * 158.5, 141.5, 0)
    hm.castShadow = true
    hm.receiveShadow = true
    trophy.add(hm)
  }

  // Yellow base drum: bottom is rounded, top gets covered by the orange lip.
  const basePoints = [
    [146, -234], [151, -232], [153, -227], [154, -219], [153.5, -211], [153, -201],
    [152, -184], [150, -162], [147, -140], [142, -118], [135, -105], [126, -99],
    [112, -97.5], [90, -97], [60, -97], [0, -97],
  ]
  const baseGeo = new LatheGeometry(smoothProfile(basePoints), 112)
  const base = new Mesh(baseGeo, baseYellow)
  base.castShadow = true
  base.receiveShadow = true
  const baseRig = new Group()
  const BASE_SCALE_Y = 1
  baseRig.add(base)

  // Beige underside visible because the reference is viewed a touch from below.
  const beigeDisk = new Mesh(new CircleGeometry(146, 96), beige)
  beigeDisk.rotation.x = Math.PI / 2
  beigeDisk.position.set(0, -234.2, 0)
  beigeDisk.receiveShadow = true
  baseRig.add(beigeDisk)
  baseRig.scale.y = BASE_SCALE_Y
  baseRig.position.y = 0
  trophy.add(baseRig)

  // Star extrude. Front of the cup at this height is around z=158, so the back of the star sits in it.
  function starShape(outer, inner) {
    const pts = []
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + i * Math.PI / 5
      const rr = i % 2 === 0 ? outer : inner
      pts.push(new Vector2(Math.cos(a) * rr, Math.sin(a) * rr))
    }
    const s = new Shape()
    for (let i = 0; i < 10; i++) {
      const p = pts[i], prev = pts[(i + 9) % 10], next = pts[(i + 1) % 10]
      const cut = i % 2 === 0 ? 0.42 : 0.32
      const a = p.clone().lerp(prev, cut), b = p.clone().lerp(next, cut)
      if (i === 0) s.moveTo(a.x, a.y); else s.lineTo(a.x, a.y)
      s.quadraticCurveTo(p.x, p.y, b.x, b.y)
    }
    s.closePath()
    return s
  }
  const starGeo = new ExtrudeGeometry(starShape(104, 52), {
    depth: 12, bevelEnabled: true, bevelThickness: 6.5, bevelSize: 7.0, bevelSegments: 9, curveSegments: 32,
  })
  starGeo.translate(0, 0, 0)
  const star = new Mesh(starGeo, paleYellow)
  star.position.set(39.5, 156, 158)
  star.castShadow = true
  star.receiveShadow = true
  trophy.add(star)

  /** 原始坐标包围盒 → 把杯体平移到 -center，art 绕原点缩放/自转 = 绕视觉中心 */
  root.updateMatrixWorld(true)
  const raw = measureGroup(trophy)
  trophy.position.set(-raw.center[0], -raw.center[1], -raw.center[2])

  const bounds = {
    width: raw.width * TROPHY3D_ART_SCALE,
    height: raw.height * TROPHY3D_ART_SCALE,
    depth: raw.depth * TROPHY3D_ART_SCALE,
  }
  /** 旧独立舞台：trophy 组原本在 (0, TROPHY3D_CENTER_Y, 0) + 原始坐标×ART_SCALE；root 原点应落在旧世界包围盒中心 */
  const legacyPosition = [
    raw.center[0] * TROPHY3D_ART_SCALE,
    TROPHY3D_CENTER_Y + raw.center[1] * TROPHY3D_ART_SCALE,
    raw.center[2] * TROPHY3D_ART_SCALE,
  ]

  // 6 颗闪烁星：位置 / 大小 / 节拍与旧 2D 排名提示保持一致，仍围绕奖杯两侧
  const SPARK_DATA = [
    { id: 'left-big', x: 17.96, y: 33.35, size: 3.6, kind: 'star', color: '#FDE124', phase: 0.1, period: 1.05, appearAt: 0.32, rotation: -0.2 },
    { id: 'left-small', x: 18.33, y: 47.19, size: 2.05, kind: 'star', color: '#FDF3C9', phase: 1.4, period: 0.95, appearAt: 0.44, rotation: 0.12 },
    { id: 'left-dot', x: 11.0, y: 42.3, size: 1.05, kind: 'dot', color: '#FDF3C9', phase: 0.7, period: 0.8, appearAt: 0.52, rotation: 0 },
    { id: 'right-big', x: 86.85, y: 70.2, size: 3.28, kind: 'star', color: '#FDE124', phase: 0.8, period: 1.15, appearAt: 0.36, rotation: 0.24 },
    { id: 'right-small', x: 76.05, y: 71.09, size: 1.8, kind: 'star', color: '#FDF3C9', phase: 2.1, period: 1.0, appearAt: 0.48, rotation: -0.12 },
    { id: 'right-dot', x: 87.52, y: 59.69, size: 1.65, kind: 'dot', color: '#FDF3C9', phase: 1.6, period: 0.85, appearAt: 0.56, rotation: 0 },
  ]
  const SPARK_SPREAD = 1.32
  function fourPointStar(r) {
    const sh = new Shape()
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4
      const rr = i % 2 === 0 ? r : r * 0.28
      if (i === 0) sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
      else sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
    }
    sh.closePath()
    return sh
  }

  const sparkMeshes = SPARK_DATA.map((sp) => {
    const geo = sp.kind === 'dot' ? new CircleGeometry(1, 24) : new ShapeGeometry(fourPointStar(1))
    const mat = new MeshBasicMaterial({ color: sp.color, transparent: true, depthTest: false, depthWrite: false })
    const mesh = new Mesh(geo, mat)
    const sx = 50 + (sp.x - 50) * 0.8 * SPARK_SPREAD
    const sy = 50 + (sp.y - 50) * 0.8 * SPARK_SPREAD
    /** 旧舞台的设计坐标 → root 局部坐标（root 原点＝旧视觉中心）；z 收到模型平面，透视下不因靠前而放大 */
    mesh.position.set((sx / 100) * W - W / 2 - legacyPosition[0], H / 2 - (sy / 100) * H - legacyPosition[1], 0)
    mesh.renderOrder = 10
    root.add(mesh)
    return { sp, mesh, mat }
  })

  let shadowMat = null
  let groundShadow = null
  let shadowBaseScale = 1
  if (shadowMode !== 'none') {
    const billboard = shadowMode === 'billboard'
    shadowMat = new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !billboard,
      uniforms: { uOpacity: { value: TROPHY3D_SHADOW_OPACITY } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uOpacity; varying vec2 vUv; void main(){ float d = length((vUv - 0.5) * 2.0); if (d >= 1.0) discard; float a = pow(1.0 - d, 1.5) * uOpacity; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }',
    })
    if (billboard) {
      /** 旧正交相机：竖直面片放在旧世界 (-12,-226,-300)，相机从下往上看时投影到杯底下方 */
      groundShadow = new Mesh(new PlaneGeometry(260, 52), shadowMat)
      groundShadow.position.set(-12 - legacyPosition[0], -226 - legacyPosition[1], -300 - legacyPosition[2])
      shadowBaseScale = TROPHY3D_ART_SCALE / 0.8
    } else {
      /** 共享透视舞台：水平椭圆软影贴在底部水平面（root 原点在包围盒中心，底边 y=-height/2） */
      groundShadow = new Mesh(new PlaneGeometry(300, 120), shadowMat)
      groundShadow.rotation.x = -Math.PI / 2
      groundShadow.position.set(0, -bounds.height / 2 - 1, 0)
      shadowBaseScale = 1
    }
    groundShadow.renderOrder = -10
    root.add(groundShadow)
  }

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    const fade = 1 - exit
    const grow = clamp01(t / TROPHY3D_POP_END)
    const popped = grow < 1 ? 0.16 + 0.84 * backOut(grow) : 1
    const spinAge = Math.max(0, t - TROPHY3D_POP_END)
    art.scale.setScalar(TROPHY3D_ART_SCALE * popped)
    art.rotation.y = spinAge < TROPHY3D_SPIN_RAMP
      ? (0.5 * TROPHY3D_SPIN_SPEED * spinAge * spinAge) / TROPHY3D_SPIN_RAMP
      : TROPHY3D_SPIN_SPEED * (spinAge - TROPHY3D_SPIN_RAMP / 2)

    const transparent = fade < 1
    for (const mat of finishMats) {
      if (mat.transparent !== transparent) mat.transparent = transparent
      mat.opacity = fade
    }

    if (groundShadow) {
      groundShadow.scale.setScalar(Math.max(0.01, popped * shadowBaseScale))
      shadowMat.uniforms.uOpacity.value = TROPHY3D_SHADOW_OPACITY * popped * fade
    }

    for (const { sp, mesh, mat } of sparkMeshes) {
      const local = t - sp.appearAt
      if (local < 0 || fade <= 0.001) { mat.opacity = 0; mesh.visible = false; continue }
      const appear = local < 0.3 ? backOut(clamp01(local / 0.3)) : 1
      const wave = 0.5 + 0.5 * Math.sin((Math.PI * 2 * local) / sp.period + sp.phase)
      const radius = sp.size * 0.8 * (W / 100) * appear * (0.68 + 0.32 * wave)
      mat.opacity = clamp01(appear * (0.58 + 0.42 * wave)) * fade
      mesh.visible = radius > 0.01
      mesh.scale.setScalar(radius)
      mesh.rotation.z = sp.rotation + 0.08 * Math.sin(t * 2.2 + sp.phase)
    }
  }

  const dispose = () => {
    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isPoints) return
      try { obj.geometry?.dispose?.() } catch (e) { /* best-effort */ }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const mat of mats) { try { mat?.dispose?.() } catch (e) { /* best-effort */ } }
    })
  }

  update(0)
  return { root, bounds, legacyPosition, shadowMode, update, dispose }
}

/** 旧「独立 WebGLRenderer + 正交相机」包装：ui-kit 的 flashies-three 仍走这里，画面与之前一致。 */
export function createTrophy3DScene(canvas: any, gl: any, width: number, height: number, dpr: number): Trophy3DScene {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr)
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const scene = new Scene()
  /** 透明底：紫色由 flow-modal 的 theme 提供，场景只画奖杯 / 星星 / 投影 */
  scene.background = null

  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()

  /** 方形视口：组件放在任何正方形里都按比例缩放，不依赖具体 px */
  const camera = new OrthographicCamera(-TROPHY3D_VIEW, TROPHY3D_VIEW, TROPHY3D_VIEW, -TROPHY3D_VIEW, 1, 5000)
  camera.position.set(0, -230, 1450)
  camera.lookAt(0, 0, 0)

  const key = new DirectionalLight(0xfff1df, 2.2)
  key.position.set(-280, 520, 760)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -420
  key.shadow.camera.right = 420
  key.shadow.camera.top = 420
  key.shadow.camera.bottom = -420
  key.shadow.camera.near = 100
  key.shadow.camera.far = 2200
  key.shadow.bias = -0.0008
  key.shadow.radius = 6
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

  /** 旧正交相机看到的是杯底下方 → 继续用竖直面片影，保持原构图 */
  const model = createTrophy3DModel({ shadow: 'billboard' })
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
