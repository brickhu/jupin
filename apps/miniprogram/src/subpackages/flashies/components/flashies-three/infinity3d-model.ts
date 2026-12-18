// @ts-nocheck -- vendored three.js is JS-only; 这个模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 无限能量激活 flash 的 3D 图标：**菱形截面的玻璃 ∞ + 里面流动的红蓝渐变**。
 *
 * 形状按用户 2026-12-18 的参考图**按像素拟合**（纯程序化几何，不加载 GLB）：
 *   · 参考图里外包围盒 489 × 254 px（宽:高 = 1.93），带宽 84 px，左右两个洞各 109 × 87 px、洞心 x = ±106 px。
 *     中心线 = Gerono 族的谐波修正 `x = cos t`、`y = (B0 + B1·cos2t + B2·cos4t)·sin t·cos t`，
 *     扫半宽 0.2051 的带 → 与参考 mask 的 IoU 0.984（B0/B1/B2 见下）。
 *   · 交叉点就是原点（t = π/2、3π/2）；两段在 z 上错开 `Z_SEP`：
 *     左上→右下（t≈3π/2）那段在前、左下→右上那段在后，与参考图的叠压一致。
 *   · 截面是**菱形**：四个尖面 (side=±W, z=0) 与 (side=0, z=±D)。整条带是一个**单层非索引网格**
 *     → 每个三角面平法线：正面看到的两个切面各有自己的明暗，中间一条棱线，
 *     而不是「圆管 + 外面套一层玻璃壳」。
 *   · 玻璃感全在着色器里：红/紫/蓝/青渐变沿 uv.x 用 uTime 流动；菱形切面吃定向光 + 高光。
 *     **没有独立的玻璃壳 / 没有一圈亮边描线**（用户 2026-12-18：「为什么非要周围放一个边线」）。
 *   · 不依赖 transmission / WebGL2（小程序 canvas 只给 WebGL1 也成立）。
 *
 * 约定（见 models.ts）：root 原点 = 包围盒中心；update(t, exitProgress) 只改 uniform，
 * 不动 root 的 position/scale/rotation；相机 / 灯光 / 环境由共享舞台给。**不自转**。
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial } from './three-bundle'
import type { FlashiesModel } from './models'

const TAU = Math.PI * 2
/** 沿 ∞ 的一圈采样数（决定曲率顺滑度）。 */
export const INFINITY_PATH_SEGMENTS = 240
/** 菱形截面的一圈采样数（20：恰好让 4 个尖角都落在采样点上）。 */
export const INFINITY_CROSS_SEGMENTS = 20
/** 带在画面内的半宽（相对 x 幅度 = 1）。 */
const HALF_WIDTH = 0.2051
/** 菱形截面的半厚（z）：从中棱到两侧边缘。 */
const HALF_DEPTH = 0.12
/**
 * ∞ 中心线的 y 谐波系数（相对 x 幅度 = 1）——拟合参考图得到：
 * B0=0.85587 / B1=−0.25716 / B2=0.05728。
 */
const B0 = 0.855867
const B1 = -0.25716
const B2 = 0.057284
/** 交叉处前后错开的 z 幅度：t≈π/2 那段在后面（−Z_SEP）、t≈3π/2 那段在前面（+Z_SEP）。 */
export const INFINITY_Z_SEP = 0.06

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/** ∞ 的中心线（静止姿态，Z 轴朝相机）：`x=cos t` + 三段 cos 谐波 y；z 只用于交叉处的前后排序。 */
export function infinityCenter(t) {
  const s = Math.sin(t)
  const c = Math.cos(t)
  return [
    c,
    (B0 + B1 * Math.cos(2 * t) + B2 * Math.cos(4 * t)) * s * c,
    -INFINITY_Z_SEP * s,
  ]
}

/**
 * 沿 ∞ 扫掠一条**菱形截面**的玻璃带：**4 个切面各自一条 strip**（共享 t 方向顶点 → 沿环平滑；
 * 每面自己一份棱线顶点 → 棱线处法线不平均、硬棱）。
 * 为什么不要「一个整网格 + computeVertexNormals」：那样菱形四条棱会被平均成圆角（回到圆管）；
 * 要「菱形玻璃」，棱必须是尖的，而面内沿 t 必须光滑（不然会是一圈圈的条纹）。
 * 返回的 BufferGeometry 还没有居中（调用方用外层的 bbox 统一平移）。
 */
export function buildInfinityGeometry() {
  const N = INFINITY_PATH_SEGMENTS
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const CORNERS = 4

  for (let f = 0; f < CORNERS; f++) {
    const base = pos.length / 3
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * TAU
      const p = infinityCenter(t)
      // 数值切向（中心线是谐波 + z 小偏置，直接差分最稳）
      const eps = 1e-4
      const a0 = infinityCenter(t - eps)
      const a1 = infinityCenter(t + eps)
      let tx = a1[0] - a0[0]
      let ty = a1[1] - a0[1]
      let tz = a1[2] - a0[2]
      const tl = Math.hypot(tx, ty, tz) || 1
      tx /= tl; ty /= tl; tz /= tl
      /**
       * 截面的两个正交轴：
       *   side = T × Z（画面内的法线方向，菱形的「宽」）；
       *   bin  = side × T（≈ +Z，朝相机的「厚」）。
       */
      let sx = ty
      let sy = -tx
      let sz = 0
      const sl = Math.hypot(sx, sy, sz) || 1
      sx /= sl; sy /= sl; sz /= sl
      const bx = sy * tz - sz * ty
      const by = sz * tx - sx * tz
      const bz = sx * ty - sy * tx

      // 这一 strip 的两个棱：a=f·90° → (f+1)·90°（菱形四个尖角）
      for (let r = 0; r < 2; r++) {
        const a = ((f + r) * Math.PI) / 2
        const ca = Math.cos(a) * HALF_WIDTH
        const cb = Math.sin(a) * HALF_DEPTH
        pos.push(p[0] + sx * ca + bx * cb, p[1] + sy * ca + by * cb, p[2] + sz * ca + bz * cb)
        uv.push(i / N, r)
      }
    }
    for (let i = 0; i < N; i++) {
      // 顶点 (i,r) = base + i*2 + r；绕序沿用整网格时的那套（法线朝外）
      const a = base + i * 2
      const b = base + i * 2 + 1
      const c = base + (i + 1) * 2 + 1
      const d = base + (i + 1) * 2
      idx.push(a, d, c, a, c, b)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  /**
   * ⚠️ 首尾两排顶点（i=0 与 i=N）位置相同但各只有一个方向相邻 → computeVertexNormals 各得半个邻域，
   *    法线差一点（t=0 最右点会有细微接缝）。把这排的法线抄成同一份 → seam 完全连续。
   */
  const nor = geo.attributes.normal
  for (let f = 0; f < CORNERS; f++) {
    for (let r = 0; r < 2; r++) {
      const a = f * (N + 1) * 2 + r
      const b = f * (N + 1) * 2 + N * 2 + r
      nor.setXYZ(b, nor.getX(a), nor.getY(a), nor.getZ(a))
    }
  }
  nor.needsUpdate = true
  return geo
}

const VERT = `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = -mv.xyz;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * mv;
}
`

/**
 * 玻璃带（单层）：流动的红蓝渐变 + 菱形切面的明暗 + 高光。
 * ⚠️ 只剩一层表面 —— 不再有外圈玻璃壳 / 描边线（用户 2026-12-18）。玻璃感来自着色器本身的明暗。
 */
const GLASS_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  float around = vUv.x * 6.2831853;
  float f = around - uTime * 0.8;
  vec3 red = vec3(1.0, 0.10, 0.30);
  vec3 purple = vec3(0.58, 0.17, 0.95);
  vec3 blue = vec3(0.05, 0.33, 1.0);
  vec3 cyan = vec3(0.24, 0.84, 1.0);
  float a = 0.5 + 0.5 * sin(f);
  float b = 0.5 + 0.5 * sin(f + 2.2);
  vec3 base = mix(red, purple, a);
  base = mix(base, blue, b * 0.8);
  base = mix(base, cyan, max(0.0, sin(f * 2.0 - 0.6)) * 0.16);

  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  vec3 L1 = normalize(vec3(-0.42, 0.66, 0.62));
  vec3 L2 = normalize(vec3(0.55, -0.25, 0.72));
  float ndl = max(dot(N, L1), 0.0) * 0.9 + max(dot(N, L2), 0.0) * 0.35;
  vec3 H = normalize(L1 + V);
  float ndh = max(dot(N, H), 0.0);
  float spec = pow(ndh, 16.0) * 0.35 + pow(ndh, 56.0) * 0.55;
  vec3 col = base * (0.42 + 0.78 * ndl);
  col += vec3(1.0, 0.97, 0.94) * spec;
  gl_FragColor = vec4(col, uFade);
}
`

export interface Infinity3DModel extends FlashiesModel {}

export function createInfinity3DModel(): Infinity3DModel {
  const root = new Group()
  const geo = buildInfinityGeometry()
  geo.computeBoundingBox()
  const bb = geo.boundingBox
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const cz = (bb.min.z + bb.max.z) / 2
  geo.translate(-cx, -cy, -cz)

  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: GLASS_FRAG,
    transparent: true,
    depthWrite: true,
  })
  const mesh = new Mesh(geo, mat)
  root.add(mesh)

  const bounds = {
    width: bb.max.x - bb.min.x,
    height: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  }

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const fade = 1 - clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    mat.uniforms.uTime.value = t
    mat.uniforms.uFade.value = fade
  }

  const dispose = () => {
    try { geo.dispose?.() } catch (e) { /* best-effort */ }
    try { mat.dispose?.() } catch (e) { /* best-effort */ }
  }

  update(0)
  return { root, bounds, update, dispose }
}
