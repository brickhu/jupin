// @ts-nocheck
/**
 * ⭐ 连战「篝火」· 与 XR flame.glb 同形的代码几何（5 根粗木柴 + 9 块宽石堆）+ 程序化粒子火 / 柔光。
 *
 * 基准：apps/miniprogram/src/components/flashies/assets/flame.glb（只读它的布局参数，运行时**不读 GLB**）。
 * 从 GLB 解出的静止几何（根节点 x 缩放 1.25 后的旧世界坐标；底边 y=-350，包围盒
 * x[-226.4,254.9] y[-350,-143.1] z[-187.8,195.7] = 481.4 × 206.9 × 383.5）：
 *   · 木柴 5 根：半径 20（粗柴），长 161.2 / 203.4 / 172.8 / 218.8 / 185.8；外端落在半径
 *     88 / 132 / 98 / 146 / 108 的地面圈（y=-330），内端在 y=-188 / -158 / -178 / -150 / -170 向中心靠拢；
 *     径向 8 / 7 节交替；材质 roughness .76、metalness 0（GLB 原色 0x704330，共享棚灯比 XR 偏亮偏红，
 *     这里按实拍压到 0x5f4034 以对齐 XR 的深棕木柴）。
 *   · 石头 9 块：DodecahedronGeometry(1, 0) 低面数，半径 155 围一圈（y=-304±5），缩放
 *     (46+7·(k%3), 34+6·(k%2), 42+5·(k%3))，旋转 (.3k, .8k, .2k)；底部 20% 顶点压平贴地；
 *     每个三角面一组顶点色（GLB 是 [.88v,.73v,.50v]、v 0.78–1.0；共享灯光下偏白，按实拍调成
 *     [.92v,.74v,.45v]、v 0.76–1.0）→ 浅黄石堆的明暗切面；材质白底（靠顶点色）、roughness .94、metalness 0。
 *   · 火不在 GLB 里 —— XR 用两层 xr-particle（flashies-spark 64px 径向软点）烧出橙色火团：
 *     外层 start (1,.48,.08,.85) → end (1,.16,.01,0)、size 0.16–0.32 world、life .6–1.25s、speed .35–.85；
 *     内层 start (1,.85,.32,.9) → end (1,.42,.05,0)、size .09–.20 world、life .3–.7s；
 *     发射盒约 ±0.22 × 0.02–0.16 × ±0.06 world，向上升。换算到旧世界单位（0.16 world ≈ 75 单位）
 *     并用一套程序化 Points shader 重现（逐粒子尺寸/颜色/透明度 + 高斯软点）。为了让火团像 XR 实拍那样
 *     是一整团连续的橙色（而不是一颗颗火星），这里分四层：body（18 个大而慢的软团，撑起主体）、
 *     outer（70 颗 XR 外层火舌）、inner（16 颗亮黄火芯，留在柴堆口附近）、halo（14 个大尺寸低透明
 *     橙色软点，补 XR 实拍里火团外那圈柔和发光；模型内没有 XR 的 bglight 层）。
 *     ⚠️ 火用**正常 alpha 混合**（不是 AdditiveBlending）：XR 的橙色会把蓝底整个盖掉（实拍 R>G>B），
 *     加法混色只能把蓝底越加越亮，永远出不来橙色。粒子不随木柴自转（XR 只转 xr-gltf，xr-particle 不转）。
 *   · 地面：XR 的地面只给 flame（cookie/trophy 没有影子）；共享舞台里主光是 VSM 软影，这里加一块
 *     ShadowMaterial 水平面接住木柴/石头的投影（与 cookie 的 ShadowMaterial 同一口径，opacity .22）。
 *   · 画面尺寸：stage 按画框宽 65% fit；GLB 的轴对齐宽 481.4 在 34° 侧前机位下的可见投影 ≈ 441，
 *     且 XR 原版对 flame 的固定缩放 0.002336 = 1.02993/441 —— 所以 fit 包围盒宽取 441，屏上大小对齐 XR。
 *
 * 两种用法（约定见 models.ts）：
 *   · `createFlameBonfireModel()`：root 原点＝静止姿态（含粒子/光晕可见轨迹）的视觉包围盒中心；
 *     root 自身不带缩放/旋转，位置/缩放由共享舞台按画框 fit；木柴+石头在 art 里绕 Y 自转 1.05 rad/s；
 *   · `createFlameBonfire(...)`：旧的「独立 WebGLRenderer + 正交相机」包装（旧入口兼容）。
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  AmbientLight,
} from './three-bundle'
import type { FlashiesModel } from './models'

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const TAU = Math.PI * 2

/** GLB 的旧世界地面（底边）与根节点统一 x 缩放 —— 所有几何常量都在这套坐标里。 */
const GLB_GROUND_Y = -350
const GLB_X_SCALE = 1.25
/** 木柴：半径 20、外端 y=-330、外/内端极径与内端高度（与 flame.glb 的 5 根一一对应） */
const LOG_RADIUS = 20
const LOG_OUTER_R = [88, 132, 98, 146, 108]
const LOG_INNER_R = [12, 24, 16, 22, 14]
const LOG_INNER_Y = [-188, -158, -178, -150, -170]
const LOG_COLOR = 0x5f4034
/** 石头：9 块围在半径 155 的圈上，y=-304±5，缩放/旋转按 GLB 烘焙参数 */
const ROCK_COUNT = 9
const ROCK_RING_R = 155
const ROCK_Y = -304

/** 初始自转相位（rad）：对齐 XR hold-3 实拍帧（XR 该帧 ≈ 转 0.35 rad；共享舞台 hold-3 约在挂载后 3.1s） */
const FLAME_SPIN_PHASE = 3.38

/** 共享舞台的地面投影：太淡会像悬空，太重会抢火的光；与奖杯/饼干同一张 ShadowMaterial 口径。 */
const SHADOW_OPACITY = 0.22

/** 确定性 RNG（mulberry32）：粒子种子与包围盒每次创建一致，不依赖 Math.random。 */
function makeRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── 木柴 / 石头（与 flame.glb 的生成参数逐项一致，只把 GLB 离线烘焙搬到运行时） ───────────────

function buildLogs(content) {
  const logMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.76, metalness: 0, vertexColors: true })
  const up = new Vector3(0, 1, 0)
  const meshes = []
  for (let k = 0; k < 5; k++) {
    const a = (k * TAU) / 5 + 0.28
    const outer = new Vector3(Math.cos(a) * LOG_OUTER_R[k], -330, Math.sin(a) * LOG_OUTER_R[k])
    const inner = new Vector3(Math.cos(a + 0.18) * LOG_INNER_R[k], LOG_INNER_Y[k], Math.sin(a + 0.18) * LOG_INNER_R[k])
    const dir = inner.clone().sub(outer)
    const len = dir.length()
    const lg = new CylinderGeometry(LOG_RADIUS, LOG_RADIUS, len, k % 2 ? 7 : 8, 1, false)
    { const pa = lg.attributes.position; const col = new Float32Array(pa.count * 3); const br = 0x5f4034
      const brR = (br >> 16 & 255) / 255, brG = (br >> 8 & 255) / 255, brB = (br & 255) / 255
      for (let vi = 0; vi < pa.count; vi++) { const t = (pa.getY(vi) + len / 2) / len; const hot = Math.max(0, (t - 0.55) / 0.45) ** 1.5 * 0.88
        col[vi * 3] = brR * (1 - hot) + 1.0 * hot; col[vi * 3 + 1] = brG * (1 - hot) + 0.24 * hot; col[vi * 3 + 2] = brB * (1 - hot) + 0.035 * hot }
      lg.setAttribute('color', new BufferAttribute(col, 3)) }
    const mesh = new Mesh(lg, logMat)
    mesh.quaternion.setFromUnitVectors(up, dir.normalize())
    mesh.position.copy(outer).add(inner).multiplyScalar(0.5)
    mesh.castShadow = true
    mesh.receiveShadow = true
    content.add(mesh)
    meshes.push(mesh)
  }
  return { logMat, meshes }
}

/** 低面数石头 + 每面顶点色（与 GLB 的 COLOR_0 一致）；烘焙后把最低 20% 顶点压平到地面。 */
function makeRockGeometry() {
  const geo = new DodecahedronGeometry(1, 0)
  const pa = geo.attributes.position
  const colors = new Float32Array(pa.count * 3)
  for (let i = 0; i < pa.count; i += 3) {
    const v = 0.76 + 0.24 * ((((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1)
    const c = [0.92 * v, 0.74 * v, 0.45 * v]
    for (let j = 0; j < 3 && i + j < pa.count; j++) colors.set(c, (i + j) * 3)
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  return geo
}

function buildRocks(content) {
  const rockMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0, vertexColors: true, flatShading: true })
  const meshes = []
  for (let k = 0; k < ROCK_COUNT; k++) {
    const a = (k * TAU) / ROCK_COUNT + 0.2
    const geo = makeRockGeometry()
    const mesh = new Mesh(geo, rockMat)
    mesh.position.set(Math.cos(a) * ROCK_RING_R, ROCK_Y + (k % 2 === 0 ? 5 : -5), Math.sin(a) * ROCK_RING_R)
    mesh.scale.set(46 + (k % 3) * 7, 34 + (k % 2) * 6, 42 + (k % 3) * 5)
    mesh.rotation.set(0.3 * k, 0.8 * k, 0.2 * k)
    mesh.updateMatrix()
    // 烘焙到 content 的局部坐标（之后再统一乘 content.scale.x = 1.25，与 GLB 根缩放一致）
    geo.applyMatrix4(mesh.matrix)
    // 压平底部：把最低 20%（最多 24 单位）的顶点压到最低点，让石头是一块面贴地而不是一个尖角触地
    geo.computeBoundingBox()
    const bb = geo.boundingBox
    const yy = bb.min.y
    const cut = yy + Math.min(24, (bb.max.y - yy) * 0.2)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      if (pos.array[i * 3 + 1] < cut) pos.array[i * 3 + 1] = yy
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    mesh.position.set(0, 0, 0)
    mesh.rotation.set(0, 0, 0)
    mesh.scale.set(1, 1, 1)
    mesh.castShadow = true
    mesh.receiveShadow = true
    content.add(mesh)
    meshes.push(mesh)
  }
  return { rockMat, meshes }
}

/** 用真实顶点量包围盒（旧世界坐标；content 已带 x*1.25）。 */
function measureContent(content) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const v = new Vector3()
  content.updateMatrixWorld(true)
  content.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return
    const pa = obj.geometry.attributes.position
    for (let i = 0; i < pa.count; i++) {
      v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(obj.matrixWorld)
      if (v.x < min[0]) min[0] = v.x
      if (v.y < min[1]) min[1] = v.y
      if (v.z < min[2]) min[2] = v.z
      if (v.x > max[0]) max[0] = v.x
      if (v.y > max[1]) max[1] = v.y
      if (v.z > max[2]) max[2] = v.z
    }
  })
  return { min, max }
}

/** 与 GLB 生成脚本同口径：用「几何包围盒 8 角点变换后」的盒底对齐到 GLB_GROUND_Y。 */
function alignMeshBottom(mesh, groundY) {
  mesh.updateMatrix()
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  const bb = mesh.geometry.boundingBox
  let minY = Infinity
  for (let xi = 0; xi < 2; xi++) {
    for (let yi = 0; yi < 2; yi++) {
      for (let zi = 0; zi < 2; zi++) {
        const y = yi ? bb.max.y : bb.min.y
        const p = new Vector3(xi ? bb.max.x : bb.min.x, y, zi ? bb.max.z : bb.min.z).applyMatrix4(mesh.matrix)
        if (p.y < minY) minY = p.y
      }
    }
  }
  mesh.position.y += groundY - minY
  mesh.updateMatrix()
}

// ── 粒子火 / 柔光 ─────────────────────────────────────────────────────────────────────────────

const FIRE_VERT = `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
uniform float uPixelScale;
uniform float uFade;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha * uFade;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  // 点大小换算：aSize 是模型局部单位，× 模型世界缩放（stage 设的 root.scale）= world 尺寸；
  // 透视相机下 world→像素 = world * projectionMatrix[1][1] * 画布高/2 / -z
  // （projectionMatrix[1][1] = cot(fov/2)；⚠️ 比 Three 内置 PointsMaterial 的 scale=height/2 多这一项，
  //   否则粒子会比 XR 的 0.16–0.32 world 小 2.4 倍，火团就散成小火星了）。
  float worldScale = length(modelMatrix[1].xyz);
  gl_PointSize = max(1.0, aSize * worldScale * uPixelScale * projectionMatrix[1][1] / max(0.001, -mvPosition.z));
  gl_Position = projectionMatrix * mvPosition;
}
`

const FIRE_FRAG = `
uniform float uFalloff;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  // 径向高斯软点（对齐 flashies-spark 的 64px 软点：中心实、边缘化开）
  float edge = exp(-uFalloff);
  float falloff = max(0.0, (exp(-uFalloff * d2) - edge) / (1.0 - edge));
  float a = vAlpha * falloff;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vColor, a);
}
`

/**
 * 火团四层种子：火焰主体（body，大而慢的橙色软团）+ 外层（outer，XR 的 72 容量/34 发射率那一层）
 * + 亮黄火芯（inner，XR 的 40/25 那层）+ 柔光（halo，补 XR 实拍里火团外那圈发光）。
 * 尺寸/速度按 XR 的 world 口径换算：1 旧世界单位 ≈ 1.03/481.4 world（stage 按 481.4 的长边 fit 到
 * 65% 画框宽），所以 XR 的 0.16–0.32 world ≈ 75–150 单位；速度 .35–.85 world/s ≈ 165–400 单位/s。
 * (x0,y0,z0) 是发射点（旧世界坐标；地面 y=-350，柴堆顶约 y=-143），速度单位＝旧世界单位/秒。
 */
function makeFlameLayers() {
  const layers = []

  // 主体：大尺寸慢速橙色软团 —— 对应 XR 实拍里那团连续的橙色火焰本体（不是一颗颗火星）
  {
    const rng = makeRng(0x0badf00d)
    const seeds = []
    for (let i = 0; i < 26; i++) {
      const tint = 0.9 + rng() * 0.2
      seeds.push({
        x0: (rng() * 2 - 1) * 80,
        y0: -226 + rng() * 86,
        z0: (rng() * 2 - 1) * 22,
        life: 0.85 + rng() * 0.55,
        phase: rng() * 1.4,
        speed: 40 + rng() * 62,
        driftX: (rng() * 2 - 1) * 16,
        driftZ: (rng() * 2 - 1) * 9,
        wobble: 8 + rng() * 9,
        wobblePhase: rng() * TAU,
        wobbleSpeed: 1.6 + rng() * 1.2,
        size: 180 + rng() * 100,
        alpha: 0.4 + rng() * 0.22,
        r0: 1.0, g0: 0.5 * tint, b0: 0.09 * tint,
        r1: 1.0, g1: 0.25 * tint, b1: 0.035 * tint,
      })
    }
    layers.push({ kind: 'body', seeds, falloff: 3.4, depthTest: true, renderOrder: 29 })
  }

  // 外层：橙色火团（XR: capacity 72 / emit 34 / life .6–1.25 / size .16–.32 / start 1,.48,.08,.85 → end 1,.16,.01,0）
  {
    const rng = makeRng(0x51a7c0de)
    const seeds = []
    for (let i = 0; i < 110; i++) {
      const tint = 0.86 + rng() * 0.28
      seeds.push({
        x0: (rng() * 2 - 1) * 110,
        y0: -232 + rng() * 62,
        z0: (rng() * 2 - 1) * 30,
        life: 0.66 + rng() * 0.48,
        phase: rng() * 1.14,
        speed: 220 + rng() * 140,
        driftX: (rng() * 2 - 1) * 48,
        driftZ: (rng() * 2 - 1) * 18,
        wobble: 10 + rng() * 12,
        wobblePhase: rng() * TAU,
        wobbleSpeed: 2.0 + rng() * 1.6,
        size: 94 + rng() * 90,
        alpha: 0.84 + rng() * 0.16,
        r0: 1.0, g0: 0.52 * tint, b0: 0.10 * tint,
        r1: 1.0, g1: 0.16 * tint, b1: 0.018 * tint,
      })
    }
    layers.push({ kind: 'outer', seeds, falloff: 4.3, depthTest: true, renderOrder: 30 })
  }

  // 内层：亮黄火芯（XR: capacity 40 / emit 25 / life .3–.7 / size .09–.20 / start 1,.85,.32,.9 → end 1,.42,.05,0）
  {
    const rng = makeRng(0x2b9f4a17)
    const seeds = []
    for (let i = 0; i < 24; i++) {
      const tint = 0.9 + rng() * 0.2
      seeds.push({
        x0: (rng() * 2 - 1) * 64,
        y0: -226 + rng() * 62,
        z0: (rng() * 2 - 1) * 18,
        life: 0.34 + rng() * 0.38,
        phase: rng() * 0.72,
        speed: 210 + rng() * 190,
        driftX: (rng() * 2 - 1) * 14,
        driftZ: (rng() * 2 - 1) * 8,
        wobble: 4 + rng() * 5,
        wobblePhase: rng() * TAU,
        wobbleSpeed: 2.6 + rng() * 1.8,
        size: 50 + rng() * 50,
        alpha: 0.68 + rng() * 0.22,
        r0: 1.0, g0: 0.82 * tint, b0: 0.32 * tint,
        r1: 1.0, g1: 0.42 * tint, b1: 0.05 * tint,
      })
    }
    layers.push({ kind: 'inner', seeds, falloff: 4.8, depthTest: true, renderOrder: 31 })
  }

  // 光晕：大而淡的橙色软点（XR 实拍里火团外那圈柔和发光；Three 原版没有 bglight 层，这里补在模型内）
  {
    const rng = makeRng(0x7e11c0a5)
    const seeds = []
    for (let i = 0; i < 14; i++) {
      seeds.push({
        x0: (rng() * 2 - 1) * 40,
        y0: -162 + rng() * 62,
        z0: (rng() * 2 - 1) * 18,
        size: 280 + rng() * 170,
        alpha: 0.1 + rng() * 0.1,
        phase: rng() * TAU,
        wobX: 6 + rng() * 6,
        wobY: 5 + rng() * 5,
        wobZ: 4 + rng() * 5,
        r: 1.0,
        g: 0.36 + rng() * 0.08,
        b: 0.07 + rng() * 0.02,
      })
    }
    layers.push({ kind: 'halo', seeds, falloff: 2.5, depthTest: true, renderOrder: 25 })
  }

  return layers
}

/** 某一帧某颗粒子的状态（旧世界坐标 + 视觉尺寸/颜色/透明度）；update 与包围盒采样共用。 */
function evalFlameSeed(kind, s, tt) {
  if (kind === 'halo') {
    return {
      x: s.x0 + Math.sin(tt * 0.55 + s.phase) * s.wobX,
      y: s.y0 + Math.sin(tt * 0.43 + s.phase * 1.7) * s.wobY,
      z: s.z0 + Math.sin(tt * 0.5 + s.phase * 0.6) * s.wobZ,
      size: s.size * (0.94 + 0.06 * Math.sin(tt * 0.5 + s.phase)),
      alpha: s.alpha * (0.82 + 0.18 * Math.sin(tt * 0.8 + s.phase * 1.3)),
      r: s.r, g: s.g, b: s.b,
    }
  }
  const age = ((tt + s.phase) % s.life) / s.life
  const ts = age * s.life
  const sway = Math.sin(tt * s.wobbleSpeed + s.wobblePhase) * s.wobble * (0.25 + 0.75 * age)
  const k = Math.pow(age, 0.85)
  return {
    x: s.x0 + s.driftX * ts + sway,
    y: s.y0 + s.speed * ts,
    z: s.z0 + s.driftZ * ts + Math.cos(tt * s.wobbleSpeed * 0.7 + s.wobblePhase) * s.wobble * 0.35 * age,
    size: s.size * (0.82 + 0.42 * age),
    alpha: s.alpha * Math.min(1, age / 0.12) * Math.pow(1 - age, 0.9),
    r: s.r0 + (s.r1 - s.r0) * k,
    g: s.g0 + (s.g1 - s.g0) * k,
    b: s.b0 + (s.b1 - s.b0) * k,
  }
}

/** 粒子/光晕的完整轨迹包络（旧世界坐标）——并入 bounds，保证 stage 的 fit 不会把火裁掉。 */
function flameEnvelope(layers) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const add = (st) => {
    const h = st.size / 2
    if (st.x - h < min[0]) min[0] = st.x - h
    if (st.y - h < min[1]) min[1] = st.y - h
    if (st.z - h < min[2]) min[2] = st.z - h
    if (st.x + h > max[0]) max[0] = st.x + h
    if (st.y + h > max[1]) max[1] = st.y + h
    if (st.z + h > max[2]) max[2] = st.z + h
  }
  for (const layer of layers) {
    if (layer.kind === 'halo') {
      // 光晕是慢周期（约 11s）漂移：直接按振幅解析取上界，避免采样漏掉极值
      for (const s of layer.seeds) {
        const h = (s.size * 0.84) / 2
        if (s.x0 - s.wobX - h < min[0]) min[0] = s.x0 - s.wobX - h
        if (s.y0 - s.wobY - h < min[1]) min[1] = s.y0 - s.wobY - h
        if (s.z0 - s.wobZ - h < min[2]) min[2] = s.z0 - s.wobZ - h
        if (s.x0 + s.wobX + h > max[0]) max[0] = s.x0 + s.wobX + h
        if (s.y0 + s.wobY + h > max[1]) max[1] = s.y0 + s.wobY + h
        if (s.z0 + s.wobZ + h > max[2]) max[2] = s.z0 + s.wobZ + h
      }
      continue
    }
    for (let tt = 0; tt < 1.3; tt += 0.02) {
      for (const s of layer.seeds) {
        const st = evalFlameSeed(layer.kind, s, tt)
        // 只把「看得见」的部分并入包围盒：alpha<0.55 的尾迹/边缘不参与 fit（否则细长尾迹会把
        // 石堆挤小）；高斯软点可见半径约 0.34×size，比整个点面片小。
        if (st.alpha < 0.55) continue
        add({ x: st.x, y: st.y, z: st.z, size: st.size * 0.68 })
      }
    }
  }
  return { min, max }
}

const scratchSize = new Vector2()

function buildFlamePoints(layer, center) {
  const n = layer.seeds.length
  const pos = new Float32Array(n * 3)
  const sizes = new Float32Array(n)
  const colors = new Float32Array(n * 3)
  const alphas = new Float32Array(n)
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('aSize', new BufferAttribute(sizes, 1))
  geo.setAttribute('aColor', new BufferAttribute(colors, 3))
  geo.setAttribute('aAlpha', new BufferAttribute(alphas, 1))
  const mat = new ShaderMaterial({
    uniforms: {
      uPixelScale: { value: 1000 },
      uFade: { value: 1 },
      uFalloff: { value: layer.falloff },
    },
    vertexShader: FIRE_VERT,
    fragmentShader: FIRE_FRAG,
    // ⚠️ 用正常 alpha 混合，不是 AdditiveBlending：XR 的橙色火团会把蓝底完全盖掉
    // （实拍色 R>G>B，如 238,151,64；加法混色只能把蓝底越加越亮，永远出不来橙色）
    transparent: true,
    depthWrite: false,
    depthTest: layer.depthTest,
  })
  const points = new Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = layer.renderOrder
  // 点大小是像素单位：只有拿到渲染器的画布尺寸才能复刻 PointsMaterial 的透视衰减
  points.onBeforeRender = (renderer) => {
    renderer.getSize(scratchSize)
    const pr = typeof renderer.getPixelRatio === 'function' ? renderer.getPixelRatio() : 1
    mat.uniforms.uPixelScale.value = scratchSize.y * pr * 0.5
  }
  return { points, geo, mat, pos, sizes, colors, alphas, layer, center }
}

function writeFlamePoints(buf, tt, fade) {
  const { layer, pos, sizes, colors, alphas, center } = buf
  for (let i = 0; i < layer.seeds.length; i++) {
    const st = evalFlameSeed(layer.kind, layer.seeds[i], tt)
    pos[i * 3] = st.x - center[0]
    pos[i * 3 + 1] = st.y - center[1]
    pos[i * 3 + 2] = st.z - center[2]
    sizes[i] = st.size
    colors[i * 3] = st.r
    colors[i * 3 + 1] = st.g
    colors[i * 3 + 2] = st.b
    alphas[i] = st.alpha
  }
  buf.geo.attributes.position.needsUpdate = true
  buf.geo.attributes.aSize.needsUpdate = true
  buf.geo.attributes.aColor.needsUpdate = true
  buf.geo.attributes.aAlpha.needsUpdate = true
  buf.mat.uniforms.uFade.value = fade
}

export interface FlameBonfireModel extends FlashiesModel {}

export interface FlameBonfireScene {
  renderAt(t: number, exitProgress?: number): void
  dispose(): void
}

export function createFlameBonfireModel(): FlameBonfireModel {
  const root = new Group()
  /** 自转组：木柴+石头（XR 只转 xr-gltf，粒子是不转的兄弟节点） */
  const art = new Group()
  root.add(art)
  const content = new Group()
  content.scale.x = GLB_X_SCALE
  art.add(content)
  /** 粒子/光晕组：不随 art 自转（与 XR 的 xr-particle 一致） */
  const fireRoot = new Group()
  root.add(fireRoot)

  const { logMat, meshes: logMeshes } = buildLogs(content)
  const { rockMat, meshes: rockMeshes } = buildRocks(content)

  // 底板对齐：用几何包围盒角点（同 GLB 生成脚本的 Box3.setFromObject 口径），每块都落到 y=-350
  root.updateMatrixWorld(true)
  for (const m of logMeshes) alignMeshBottom(m, GLB_GROUND_Y)
  for (const m of rockMeshes) alignMeshBottom(m, GLB_GROUND_Y)
  root.updateMatrixWorld(true)

  // 静止几何包围盒（旧世界坐标；此时 content 还在原点、只带 x=1.25 缩放）
  const meshBox = measureContent(content)
  const layers = makeFlameLayers()
  const env = flameEnvelope(layers)
  const rawMin = [Math.min(meshBox.min[0], env.min[0]), Math.min(meshBox.min[1], env.min[1]), Math.min(meshBox.min[2], env.min[2])]
  const rawMax = [Math.max(meshBox.max[0], env.max[0]), Math.max(meshBox.max[1], env.max[1]), Math.max(meshBox.max[2], env.max[2])]
  /**
   * ⚠️ bounds 是给共享舞台 fit 用的**画框包围盒**，不是机械的轴对齐 AABB：
   *   · 宽取 F3_FIT_EDGE = 441 而不是 GLB 的 481.4：宽石圈躺在水平面上，相机在 34° 侧前方看，
   *     481 的轴对齐宽投到画面上只有 ~441（≈ 0.92 倍）；XR 原版对 flame 用的固定缩放 0.002336
   *     = 共享舞台 65% fit 的 1.03 world / 441 —— 取 441 才能让三屏里火焰的画面大小和 XR 实拍一致
   *     （直接拿 481 去 fit 会小 8.4%，石堆/木柴都明显小一圈）。
   *   · 高也封顶在 441（F3_FIT_EDGE）：光晕/淡尾迹可以略微越出这个框（只影响 fit 输入，不会被裁），
   *     但 fit 的长边始终是 441 → scale 恒为 1.02993/441 = 0.002335（≈ XR 的 0.002336）；
   *   · 底边仍是真实几何的 y=-350（stage 用它对齐 F3_GROUND_Y）。
   */
  const F3_FIT_EDGE = 441
  // 底边只认真实几何的最低点（木柴/石头底）：光晕软点可以略微晕到地面以下，但不能把整堆垫高
  rawMin[1] = meshBox.min[1]
  rawMax[1] = Math.min(rawMax[1], rawMin[1] + F3_FIT_EDGE)
  const center = [(rawMin[0] + rawMax[0]) / 2, (rawMin[1] + rawMax[1]) / 2, (rawMin[2] + rawMax[2]) / 2]
  const bounds = {
    width: F3_FIT_EDGE,
    height: rawMax[1] - rawMin[1],
    depth: rawMax[2] - rawMin[2],
  }
  /** 旧独立舞台：root 在原点时旧世界坐标 = 原坐标；root 原点（包围盒中心）在旧世界的位置 */
  const legacyPosition = [center[0], center[1], center[2]]

  // 把几何归到「root 原点＝包围盒中心」：content 平移到 -center（再乘 x*1.25 后 = 旧世界 − center）
  content.position.set(-center[0], -center[1], -center[2])
  root.updateMatrixWorld(true)

  // 粒子火（旧世界 − center，直接挂在 root 的 fireRoot 下）
  const flameBufs = layers.map((layer) => buildFlamePoints(layer, center))
  for (const buf of flameBufs) fireRoot.add(buf.points)

  // 地面投影：ShadowMaterial 平面接住主光的 VSM 阴影（与奖杯/饼干同一张共享 ground 的落点）
  const shadowMat = new ShadowMaterial({ opacity: SHADOW_OPACITY, transparent: true, depthWrite: false })
  const shadowPlane = new Mesh(new PlaneGeometry(Math.max(560, bounds.width * 1.2), Math.max(560, bounds.depth * 1.2)), shadowMat)
  shadowPlane.rotation.x = -Math.PI / 2
  shadowPlane.position.y = -bounds.height / 2 + 0.6
  shadowPlane.receiveShadow = true
  shadowPlane.renderOrder = -10
  root.add(shadowPlane)

  const finishMats = [logMat, rockMat]
  let faded = false
  const setFade = (fade) => {
    const transparent = fade < 1
    if (faded !== transparent) {
      for (const mat of finishMats) mat.transparent = transparent
      faded = transparent
    }
    for (const mat of finishMats) mat.opacity = fade
    shadowMat.opacity = SHADOW_OPACITY * fade
    for (const buf of flameBufs) buf.mat.uniforms.uFade.value = fade
  }

  const update = (time, exitProgress = 0) => {
    const tt = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    const fade = 1 - exit
    for (const buf of flameBufs) writeFlamePoints(buf, tt, fade)
    art.rotation.y = tt * 1.05 + FLAME_SPIN_PHASE
    setFade(fade)
    // 自转/淡出后再刷一次世界矩阵，确保包围盒/视锥判断立即生效
    art.updateMatrixWorld(true)
  }

  const dispose = () => {
    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isPoints) return
      try { obj.geometry?.dispose?.() } catch (e) { /* best-effort */ }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const mat of mats) {
        try { mat?.map?.dispose?.() } catch (e) { /* best-effort */ }
        try { mat?.dispose?.() } catch (e) { /* best-effort */ }
      }
    })
  }

  update(0)
  return { root, bounds, legacyPosition, update, dispose }
}

/** 旧「独立 WebGLRenderer + 正交相机」包装（兼容旧入口；共享舞台不走这里）。 */
export function createFlameBonfire(canvas, gl, width, height, dpr) {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false); renderer.outputColorSpace = SRGBColorSpace
  const scene = new Scene(); scene.background = null
  const camera = new OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 1, 2000); camera.position.set(0, 0, 1000); camera.lookAt(0, 0, 0)
  scene.add(new AmbientLight(0xffffff, 1.6))
  const key = new DirectionalLight(0xfff0dd, 2.6); key.position.set(-150, 260, 400); scene.add(key)
  const fill = new DirectionalLight(0xbfd8ff, 1.0); fill.position.set(200, 60, 300); scene.add(fill)

  const model = createFlameBonfireModel()
  // 旧正交舞台：按模型最大边 fit 进方形画框并居中（新火焰比旧版宽很多，不能再按旧世界坐标直接摆）
  const fit = (Math.min(width, height) * 0.82) / Math.max(model.bounds.width, model.bounds.height)
  model.root.scale.setScalar(fit)
  scene.add(model.root)

  function renderAt(t, exitProgress = 0) {
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    if (exit >= 1) { renderer.clear(); return }
    model.update(t)
    renderer.render(scene, camera)
  }
  return {
    renderAt,
    dispose() {
      try { model.dispose() } catch (e) { /* best-effort */ }
      try { renderer.dispose() } catch (e) { /* best-effort */ }
    },
  }
}
