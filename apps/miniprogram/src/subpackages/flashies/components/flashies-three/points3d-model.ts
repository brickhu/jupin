// @ts-nocheck -- vendored three.js is JS-only; 模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 积分到账 flash 的 3D 图标：**一颗饱满、圆润、有光泽的亮黄色五角星**，绕 Y 轴匀速自转。
 *
 * 形状按用户 2026-12-24 的参考图（亮黄高光五角星 PNG）程序化生成，不加载 GLB：
 *   · 轮廓：**经典五角星**——10 个顶点（5 个外角半径 R + 5 个内凹角半径 inner·R，
 *     inner = 0.46）连成直线边；每个角只做**切角倒圆**（外角切 32% 边长、内凹角切 9% 边长，
 *     二次贝塞尔弧），边仍然是直的、角是圆的。⚠️ 不能用 `cos^p` 之类的极坐标凸起函数：
 *     那会把角吹成 5 个宽花瓣，看起来像花不像星（2026-12-24 实拍反馈）。
 *   · 立体：把星形轮廓沿前后「吹鼓」——每一圈 θ 按纬度 φ∈[0,π] 缩放
 *     `s = sin φ`、`z = H·cos φ`（H = 0.38R）：正面最鼓、边缘落在 `z = 0`、背面镜像。
 *     这样得到一张闭合、无硬棱的鼓面网格（不是硬挤出的直壁牌牌）。
 *   · 材质：MeshPhysicalMaterial —— 亮黄 `0xffcf1a`、roughness 0.24、clearcoat 1.0，
 *     靠共享舞台的棚灯 + RoomEnvironment 打出右上高光与暗部体积感（参考图的高光同理）。
 *   · 尺寸：root 原点 = 包围盒中心（按 models.ts 契约）；fit / 落地由共享舞台统一做。
 *   · 动画：从 t=0 起绕 Y 轴匀速 `POINTS3D_SPIN_SPEED` rad/s（与饼干 / 奖杯同一套做法）；
 *     `exitProgress` 只做材质淡出，不改 root 变换。
 *
 * 用法：`createPoints3DModel()` 只产出 root / bounds / update / dispose，
 * 渲染器 / 相机 / 灯光 / 环境由 shared-stage 统一提供。
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
} from './three-bundle'
import type { FlashiesModel } from './models'

/** 图标自转：从拿到场景起匀速 1.05 rad/s，无加速段（与饼干 / 奖杯一致） */
export const POINTS3D_SPIN_SPEED = 1.05
/** 初始自转相位：0 = 正面朝向相机，第一帧就是参考图的正面星形 */
export const POINTS3D_SPIN_PHASE = 0

/** 基准外接圆半径（模型内部单位；共享舞台会按包围盒统一缩放） */
export const POINTS3D_RADIUS = 1
/** 五角星的角数 */
export const POINTS3D_TIPS = 5
/** 内凹半径 / 外接圆半径（0.46 ≈ 参考图里厚实的五角星，角仍然分明） */
export const POINTS3D_INNER_RATIO = 0.46
/** 外角倒圆：沿相邻两条边各切掉边长的多少（0 = 尖角；参考图是软胶质感的圆角） */
export const POINTS3D_TIP_ROUND = 0.32
/** 内凹角倒圆：沿相邻两条边各切掉边长的多少（内凹角只轻微磨圆） */
export const POINTS3D_VALLEY_ROUND = 0.09
/** 每个圆角用几段二次贝塞尔曲线采样成折线 */
export const POINTS3D_CORNER_SEGMENTS = 10
/** 半厚度（相对 R）：正反各鼓出 0.38R，总厚度 0.76R */
export const POINTS3D_HALF_DEPTH = 0.38
/** 绕 θ 一圈的采样数（决定星角轮廓的顺滑度） */
export const POINTS3D_THETA_SEGMENTS = 180
/** 从正面到背面的纬度分段数（内部环数 = 该值 − 1） */
export const POINTS3D_PHI_SEGMENTS = 28

const TAU = Math.PI * 2
const clamp01 = (v: any) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0))

const cross2 = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx

/**
 * 经典五角星的轮廓折线：外角 → 内凹角 → 外角… 共 10 个顶点（顶部第一个角朝上 θ=π/2），
 * 每个顶点切角倒圆（二次贝塞尔，控制点 = 原顶点）→ 90 个点的闭合折线。
 * 星形关于原点成星形凸（star-shaped），所以后面可以用「从原点沿 θ 打一条射线」取极径。
 */
function buildPointsStarContour(): Array<[number, number]> {
  const tips = POINTS3D_TIPS
  const R = POINTS3D_RADIUS
  const r = R * POINTS3D_INNER_RATIO
  /** 10 个顶点按逆时针排列：外角、内凹角交替 */
  const verts: Array<[number, number, boolean]> = []
  for (let k = 0; k < tips; k++) {
    const aOut = Math.PI / 2 + (k * TAU) / tips
    const aIn = aOut + Math.PI / tips
    verts.push([R * Math.cos(aOut), R * Math.sin(aOut), true])
    verts.push([r * Math.cos(aIn), r * Math.sin(aIn), false])
  }
  const out: Array<[number, number]> = []
  const n = verts.length
  for (let i = 0; i < n; i++) {
    const [vx, vy, isOuter] = verts[i] as [number, number, boolean]
    const [px, py] = verts[(i - 1 + n) % n] as [number, number]
    const [nx, ny] = verts[(i + 1) % n] as [number, number]
    const lenPrev = Math.hypot(px - vx, py - vy)
    const lenNext = Math.hypot(nx - vx, ny - vy)
    const round = isOuter ? POINTS3D_TIP_ROUND : POINTS3D_VALLEY_ROUND
    const dPrev = lenPrev * round
    const dNext = lenNext * round
    const ax = vx + ((px - vx) / lenPrev) * dPrev
    const ay = vy + ((py - vy) / lenPrev) * dPrev
    const cx = vx + ((nx - vx) / lenNext) * dNext
    const cy = vy + ((ny - vy) / lenNext) * dNext
    /** 二次贝塞尔：从切点 A 经控制点 V（原顶点）到切点 C —— 圆弧近似，边与角平滑相接 */
    for (let s = 0; s <= POINTS3D_CORNER_SEGMENTS; s++) {
      const t = s / POINTS3D_CORNER_SEGMENTS
      const u = 1 - t
      out.push([u * u * ax + 2 * u * t * vx + t * t * cx, u * u * ay + 2 * u * t * vy + t * t * cy])
    }
  }
  return out
}

let contourCache: Array<[number, number]> | null = null
const radiusCache = new Map<number, number>()

/**
 * ⭐ 星形轮廓的极坐标半径（θ = 0 指向 +X，π/2 指向 +Y 的顶部星角）：
 * 从原点沿 θ 打一条射线，与「切角倒圆后的经典五角星折线」求交点，返回交点到原点的距离。
 * 因为轮廓是直边 + 圆角的五角星（不是宽花瓣），半径曲线在角附近仍然收得很尖、凹槽很深。
 */
export function pointsStarRadiusOf(theta: number): number {
  const key = Math.round((((theta % TAU) + TAU) % TAU) * 1e6) / 1e6
  const hit = radiusCache.get(key)
  if (hit !== undefined) return hit
  if (!contourCache) contourCache = buildPointsStarContour()
  const pts = contourCache
  const ux = Math.cos(theta)
  const uy = Math.sin(theta)
  let best = 0
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const a = pts[i] as [number, number]
    const b = pts[(i + 1) % n] as [number, number]
    const ex = b[0] - a[0]
    const ey = b[1] - a[1]
    const den = cross2(ux, uy, ex, ey)
    if (Math.abs(den) < 1e-12) continue
    const t = cross2(a[0], a[1], ex, ey) / den
    const s = cross2(a[0], a[1], ux, uy) / den
    if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t > best) best = t
  }
  radiusCache.set(key, best)
  return best
}

/** 生成鼓起的五角星闭合网格（正面极点 → 若干环 → 背面极点） */
export function buildPointsStarGeometry(): BufferGeometry {
  const cols = POINTS3D_THETA_SEGMENTS
  const rings = POINTS3D_PHI_SEGMENTS
  const R = POINTS3D_RADIUS
  const H = POINTS3D_HALF_DEPTH * R
  const positions: number[] = []
  const indices: number[] = []
  /** θ 的半径只按列算一次（180 次射线求交），环上共用 */
  const radii: number[] = []
  for (let j = 0; j < cols; j++) radii.push(pointsStarRadiusOf((j / cols) * TAU))

  /** 正面极点（z = +H） */
  positions.push(0, 0, H)
  /** 内部环：φ = kπ/rings（k = 1..rings−1） */
  for (let k = 1; k < rings; k++) {
    const phi = (k * Math.PI) / rings
    const s = Math.sin(phi)
    const z = H * Math.cos(phi)
    for (let j = 0; j < cols; j++) {
      const theta = (j / cols) * TAU
      const rr = (radii[j] as number) * s
      positions.push(rr * Math.cos(theta), rr * Math.sin(theta), z)
    }
  }
  /** 背面极点（z = −H） */
  const backPole = 1 + (rings - 1) * cols
  positions.push(0, 0, -H)

  const ringVertex = (k: number, j: number) => 1 + (k - 1) * cols + ((j + cols) % cols)

  /** 正面：极点 → 第一环（逆时针朝 +Z 外侧） */
  for (let j = 0; j < cols; j++) {
    indices.push(0, ringVertex(1, j), ringVertex(1, j + 1))
  }
  /** 环与环之间（φ 增大的方向 × θ 增大的方向 = 外侧法线） */
  for (let k = 1; k < rings - 1; k++) {
    for (let j = 0; j < cols; j++) {
      const a = ringVertex(k, j)
      const b = ringVertex(k + 1, j)
      const c = ringVertex(k, j + 1)
      const d = ringVertex(k + 1, j + 1)
      indices.push(a, b, c, c, b, d)
    }
  }
  /** 背面：最后一环 → 背面极点（朝 −Z 外侧） */
  const lastRing = rings - 1
  for (let j = 0; j < cols; j++) {
    indices.push(ringVertex(lastRing, j), backPole, ringVertex(lastRing, j + 1))
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  geo.computeBoundingBox()
  /** 平移到包围盒中心（root 原点 = 静止姿态包围盒中心，契约见 models.ts） */
  const box = geo.boundingBox
  if (box) {
    const cx = (box.min.x + box.max.x) / 2
    const cy = (box.min.y + box.max.y) / 2
    const cz = (box.min.z + box.max.z) / 2
    geo.translate(-cx, -cy, -cz)
    geo.computeBoundingBox()
  }
  return geo
}

export function createPoints3DModel(): FlashiesModel {
  const geo = buildPointsStarGeometry()
  const box = geo.boundingBox
  const bounds = box
    ? {
        width: box.max.x - box.min.x,
        height: box.max.y - box.min.y,
        depth: box.max.z - box.min.z,
      }
    : { width: 2, height: 2, depth: 0.8 }

  const mat = new MeshPhysicalMaterial({
    color: 0xffcf1a,
    roughness: 0.24,
    metalness: 0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
  })
  const mesh = new Mesh(geo, mat)
  const art = new Group()
  art.add(mesh)
  const root = new Group()
  root.add(art)

  const setFade = (fade: number) => {
    const transparent = fade < 1
    if (mat.transparent !== transparent) mat.transparent = transparent
    mat.opacity = fade
  }

  const update = (time: number, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(exitProgress)
    /** 从拿到场景起就绕 Y 轴匀速自转（没有弹入缩放 / 加速段） */
    art.rotation.y = t * POINTS3D_SPIN_SPEED + POINTS3D_SPIN_PHASE
    setFade(1 - exit)
  }

  const dispose = () => {
    try { geo.dispose?.() } catch (e) { /* best-effort */ }
    try { mat.dispose?.() } catch (e) { /* best-effort */ }
  }

  update(0)
  return { root, bounds, update, dispose }
}
