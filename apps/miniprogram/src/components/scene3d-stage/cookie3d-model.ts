// @ts-nocheck -- vendored three.js build is JS-only; this module is the cookie scene sibling of trophy3d-model.ts.
/**
 * ⭐ 饼干到账 · WebGL 3D 饼干（flow-modal 的 `cookie` step）。
 *
 * 参考用户 2026-12-15 的饼干图片：一圈略不规则的烤饼轮廓、暖金棕色的厚软饼身、
 * 表面嵌 10 颗深棕巧克力豆。轮廓按参考图取样（96 点），正面 / 背面各有一组巧克力豆。
 * 用 WebGL 的挤压圆饼（上半扁球 + 下半扁球）与噪声巧克力豆来呈现 3D 感，
 * 配合同一套棚灯 + 环境光的 PBR 材质、真投影与底部柔边地面投影。
 *
 * 动画：0–0.55s 从中心 backOut 放大（0.14→1，整体 0.85 缩）；0.55s 后绕 Y 轴自转
 * （1.05 rad/s，0.35s 内加速），**不上下晃动**。周围一圈红黄蓝圆点从 ~0.3s 起错峰闪烁。
 * 0ms 的场内音效由 stage 用 `canvasSceneOf('cookie').sounds` 播（220ms 落桌声）。
 */
import * as THREE from '../../lib/vendor/three-bundle'
import { RoomEnvironment } from '../../lib/vendor/three/addons/RoomEnvironment.js'

/** 方形视口半宽（世界单位） */
export const COOKIE3D_VIEW = 349
export const COOKIE3D_POP_END = 0.55
export const COOKIE3D_SPIN_SPEED = 1.05
export const COOKIE3D_SPIN_RAMP = 0.35
export const COOKIE3D_ART_SCALE = 0.85
export const COOKIE3D_SHADOW_OPACITY = 0.34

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

/** 周围一圈红黄蓝圆点（比最初向中心收近约 17%；0.85 主体下仍贴着饼边外一圈，不压到饼身） */
const COLOR_DOTS = [
  { x: -254.59, y: 89.86, r: 15, color: '#FF4D4F', phase: 0.2, period: 1.05, appearAt: 0.28 },
  { x: -208.0, y: 206.34, r: 8, color: '#FFD43B', phase: 1.2, period: 0.92, appearAt: 0.36 },
  { x: -76.54, y: 264.58, r: 10, color: '#3D7CFF', phase: 2.1, period: 1.16, appearAt: 0.3 },
  { x: 93.18, y: 262.08, r: 13, color: '#FF4D4F', phase: 0.7, period: 1.0, appearAt: 0.33 },
  { x: 231.3, y: 193.02, r: 7, color: '#FFD43B', phase: 1.7, period: 0.86, appearAt: 0.42 },
  { x: 264.58, y: 68.22, r: 10, color: '#3D7CFF', phase: 0.4, period: 1.12, appearAt: 0.38 },
  { x: 253.76, y: -96.51, r: 14, color: '#FF4D4F', phase: 2.4, period: 1.04, appearAt: 0.31 },
  { x: 198.02, y: -217.98, r: 8, color: '#FFD43B', phase: 1.0, period: 0.9, appearAt: 0.46 },
  { x: 53.25, y: -267.9, r: 11, color: '#3D7CFF', phase: 1.5, period: 1.08, appearAt: 0.35 },
  { x: -106.5, y: -262.08, r: 9, color: '#FF4D4F', phase: 0.9, period: 0.95, appearAt: 0.43 },
  { x: -231.3, y: -171.39, r: 12, color: '#FFD43B', phase: 2.0, period: 1.1, appearAt: 0.33 },
  { x: -264.58, y: -48.26, r: 7, color: '#3D7CFF', phase: 0.0, period: 0.84, appearAt: 0.5 },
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
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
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
  return new THREE.Vector3(-dx, -dy, 1).normalize()
}

/** 一个不规则圆球的巧克力豆几何：用几个正弦扰动做手工感，避免每颗都像圆珠 */
function makeChipGeometry(seed) {
  const geo = new THREE.SphereGeometry(1, 22, 16)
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

export interface Cookie3DScene {
  /** 按入场后的秒数画一帧 */
  renderAt(t: number, exitProgress?: number): void
  /** 释放资源（组件 detach 时调用） */
  dispose(): void
}

export function createCookie3DScene(canvas: any, gl: any, width: number, height: number, dpr: number): Cookie3DScene {
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr)
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  scene.background = null

  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()

  /** 略从前上方看（about 4°）—— 既有参考图的正面感觉，也能看出厚度 */
  const camera = new THREE.OrthographicCamera(-COOKIE3D_VIEW, COOKIE3D_VIEW, COOKIE3D_VIEW, -COOKIE3D_VIEW, 1, 5000)
  camera.position.set(0, 90, 1450)
  camera.lookAt(0, 0, 0)

  const key = new THREE.DirectionalLight(0xfff1df, 2.2)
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

  const fill = new THREE.DirectionalLight(0xffeadb, 0.72)
  fill.position.set(430, 80, 620)
  scene.add(fill)

  const rim = new THREE.DirectionalLight(0xffffff, 0.45)
  rim.position.set(80, 260, -600)
  scene.add(rim)

  const bounce = new THREE.DirectionalLight(0xffd8bc, 2.0)
  bounce.position.set(-100, -420, 520)
  scene.add(bounce)

  const cookieMat = new THREE.MeshPhysicalMaterial({
    color: 0xd09756, roughness: 0.62, metalness: 0.0, clearcoat: 0.03, clearcoatRoughness: 0.65, envMapIntensity: 0.42,
  })
  const chipDark = new THREE.MeshStandardMaterial({ color: 0x5d3c29, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.42 })
  const chipMid = new THREE.MeshStandardMaterial({ color: 0x6f4932, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.42 })

  const cookie = new THREE.Group()
  /** 轮廓 bbox 中心 (−0.15, 0.47)，这个微移把它摆到正中心 */
  cookie.position.set(0.15, -0.47, 0)
  scene.add(cookie)

  const body = new THREE.Mesh(makeCookieGeometry(), cookieMat)
  body.castShadow = true
  body.receiveShadow = true
  cookie.add(body)

  const chipGeos = [makeChipGeometry(0.7), makeChipGeometry(2.1), makeChipGeometry(4.3)]
  const zAxis = new THREE.Vector3(0, 0, 1)
  const addChip = (c, side, i) => {
    const geo = chipGeos[i % chipGeos.length]
    const mat = i % 2 === 0 ? chipDark : chipMid
    const mesh = new THREE.Mesh(geo, mat)
    const rz = side > 0 ? Math.min(c.rx, c.ry) * 0.42 : Math.min(c.rx, c.ry) * 0.38
    mesh.scale.set(c.rx, c.ry, rz)
    const top = cookieTopZ(c.x, c.y)
    /** 正面法线朝 +Z；背面法线朝 -Z（用同一高度函数镜像） */
    const n = side > 0 ? topNormal(c.x, c.y) : new THREE.Vector3(topNormal(c.x, c.y).x, topNormal(c.x, c.y).y, -1).normalize()
    const qz = new THREE.Quaternion().setFromAxisAngle(zAxis, (i % 5 - 2) * 0.3)
    const qn = new THREE.Quaternion().setFromUnitVectors(zAxis, n)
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

  /** 底部柔边地面投影：屏幕对齐的一片渐隐椭圆（不需要光照） */
  const shadowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    uniforms: { uOpacity: { value: COOKIE3D_SHADOW_OPACITY } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uOpacity; varying vec2 vUv; void main(){ float d = length((vUv - 0.5) * 2.0); if (d >= 1.0) discard; float a = pow(1.0 - d, 1.5) * uOpacity; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }',
  })
  /** 投影按当前饼干尺寸同比收小并贴到饼干下沿（基准是 0.95 时代的位置） */
  const shadowScale = COOKIE3D_ART_SCALE / 0.95
  const groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(300, 50), shadowMat)
  groundShadow.position.set(0, -286 * shadowScale, -300 * shadowScale)
  groundShadow.renderOrder = -10
  scene.add(groundShadow)

  /** 周围一圈红黄蓝圆点：不参与光照，用纯色 + 透明度 / 缩放闪 */
  const dotGeo = new THREE.CircleGeometry(1, 24)
  const dotMeshes = COLOR_DOTS.map((d) => {
    const mat = new THREE.MeshBasicMaterial({ color: d.color, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
    const mesh = new THREE.Mesh(dotGeo, mat)
    mesh.position.set(d.x, d.y, 320)
    mesh.renderOrder = 20
    scene.add(mesh)
    return { d, mesh, mat }
  })

  const renderAt = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    /** 退场统一由相机 zoom 做「整体缩到中心消失」；父级 CSS transform 对原生 WebGL canvas 不生效 */
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    if (exit >= 1) { renderer.clear(); return }
    camera.zoom = 1 - exit
    camera.updateProjectionMatrix()
    const grow = clamp01(t / COOKIE3D_POP_END)
    const popped = grow < 1 ? 0.14 + 0.86 * backOut(grow) : 1
    const spinAge = Math.max(0, t - COOKIE3D_POP_END)
    cookie.scale.setScalar(COOKIE3D_ART_SCALE * popped)
    cookie.rotation.y = spinAge < COOKIE3D_SPIN_RAMP
      ? (0.5 * COOKIE3D_SPIN_SPEED * spinAge * spinAge) / COOKIE3D_SPIN_RAMP
      : COOKIE3D_SPIN_SPEED * (spinAge - COOKIE3D_SPIN_RAMP / 2)
    groundShadow.scale.setScalar(Math.max(0.01, popped * shadowScale))
    shadowMat.uniforms.uOpacity.value = COOKIE3D_SHADOW_OPACITY * popped
    for (const { d, mesh, mat } of dotMeshes) {
      const local = t - d.appearAt
      if (local < 0) { mesh.visible = false; continue }
      const appear = local < 0.26 ? backOut(clamp01(local / 0.26)) : 1
      const wave = 0.5 + 0.5 * Math.sin((TWO_PI * local) / d.period + d.phase)
      mesh.visible = true
      mesh.scale.setScalar(d.r * appear * (0.62 + 0.38 * wave))
      mat.opacity = clamp01(appear * (0.5 + 0.5 * wave))
    }
    renderer.render(scene, camera)
  }

  return {
    renderAt,
    dispose() {
      try { scene.environment?.dispose?.() } catch (e) { /* best-effort */ }
      /** r162 的 renderer.dispose() 会读 self.cancelAnimationFrame；小程序没有 self，直接丢上下文 */
      try { renderer.forceContextLoss?.() } catch (e) { /* best-effort */ }
    },
  }
}
