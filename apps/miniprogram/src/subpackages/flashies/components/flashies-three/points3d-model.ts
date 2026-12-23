// @ts-nocheck -- vendored three.js is JS-only; 模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 积分到账 flash 的 3D 图标：**一颗饱满、圆润、有光泽的亮黄色五角星**，绕 Y 轴匀速自转。
 *
 * 形状按用户 2026-12-24 的参考图（亮黄高光五角星 PNG）程序化生成，不加载 GLB：
 *   · 轮廓：极坐标圆润五角星 `r(θ) = R·(inner + (1 − inner)·|cos(2.5·(θ − π/2))|^p)`——
 *     5 个角朝上（θ = π/2）+ 其余 4 个均匀分布；`inner = 0.5` 让五角厚实，
 *     `p = 0.8` 把尖角磨圆，与参考图的软胶/糖块质感一致。
 *   · 立体：把星形轮廓沿前后「吹鼓」——每一圈 θ 按纬度 φ∈[0,π] 缩放
 *     `s = sin φ`、`z = H·cos φ`（H = 0.4R）：正面最鼓、边缘落在 `z = 0`、背面镜像。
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
/** 内凹半径 / 外接圆半径（0.5 = 厚实的五角，参考图里星臂不细） */
export const POINTS3D_INNER_RATIO = 0.5
/** 圆角力度（<1 让 |cos| 的尖峰变平、星角变圆；1 是尖角） */
export const POINTS3D_TIP_ROUNDNESS = 0.8
/** 半厚度（相对 R）：正反各鼓出 0.4R，总厚度 0.8R */
export const POINTS3D_HALF_DEPTH = 0.4
/** 绕 θ 一圈的采样数（决定星角轮廓的顺滑度） */
export const POINTS3D_THETA_SEGMENTS = 180
/** 从正面到背面的纬度分段数（内部环数 = 该值 − 1） */
export const POINTS3D_PHI_SEGMENTS = 28

const TAU = Math.PI * 2
const clamp01 = (v: any) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0))

/**
 * ⭐ 星形轮廓的极坐标半径（θ = 0 指向 +X，π/2 指向 +Y 的顶部星角）。
 * 在 5 个角（θ = π/2 + 2πk/5）取 R，在角之间（θ = π/2 + π/5 + 2πk/5）取 inner·R。
 */
export function pointsStarRadiusOf(theta: number): number {
  const d = theta - Math.PI / 2
  const peak = Math.abs(Math.cos((POINTS3D_TIPS / 2) * d))
  return POINTS3D_RADIUS * (POINTS3D_INNER_RATIO + (1 - POINTS3D_INNER_RATIO) * Math.pow(peak, POINTS3D_TIP_ROUNDNESS))
}

/** 生成鼓起的五角星闭合网格（正面极点 → 若干环 → 背面极点） */
export function buildPointsStarGeometry(): BufferGeometry {
  const cols = POINTS3D_THETA_SEGMENTS
  const rings = POINTS3D_PHI_SEGMENTS
  const R = POINTS3D_RADIUS
  const H = POINTS3D_HALF_DEPTH * R
  const positions: number[] = []
  const indices: number[] = []

  /** 正面极点（z = +H） */
  positions.push(0, 0, H)
  /** 内部环：φ = kπ/rings（k = 1..rings−1） */
  for (let k = 1; k < rings; k++) {
    const phi = (k * Math.PI) / rings
    const s = Math.sin(phi)
    const z = H * Math.cos(phi)
    for (let j = 0; j < cols; j++) {
      const theta = (j / cols) * TAU
      const rr = pointsStarRadiusOf(theta) * s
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
