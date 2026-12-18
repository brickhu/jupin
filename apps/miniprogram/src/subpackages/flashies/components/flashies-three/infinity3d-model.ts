// @ts-nocheck -- vendored three.js is JS-only; 这个模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 无限能量激活 flash 的 3D 图标：**玻璃 ∞ 带 + 里面流动的红蓝渐变**。
 *
 * 造型按用户 2026-12-18 给的参考图**按像素拟合**（纯程序化几何，不加载 GLB）：
 *   · 参考图里 ∞ 的外包围盒 489 × 254 px（宽:高 = 1.93），带宽 84 px，
 *     左右两个洞 109 × 87 px、洞心在 x = ±106 px。把中心线写成 Gerono 族的谐波修正
 *     `x = cos t`、`y = (B0 + B1·cos2t + B2·cos4t)·sin t·cos t`，
 *     再扫一条半宽 0.2051 的带 → 与参考 mask 的 IoU 0.984（拟合值见下面 B0/B1/B2）。
 *   · 交叉点就是原点（t = π/2 与 3π/2）；两根带子 z 方向错开一点点（`Z_SEP`），
 *     正面看**上面那段（左上→右下）在前、左下→右上那段在后**，与参考图的叠压一致。
 *   · 截面是圆角玻璃带（半宽 0.205 / 半厚 0.10、超椭圆指数 0.55），**不做绕切线扭转**
 *     （上一版「方玻璃扭转」已被这张参考图取代）。
 *     外层是「玻璃壳」，内层按 .82 缩放，是玻璃里的渐变液体。
 *   · 渐变不是贴图：内层 ShaderMaterial 用 uv 沿环的 **u** 做红/蓝/紫/青波形，
 *     `uTime` 让波一直沿环流动（没有停顿；update 每帧把 t 喂进来）。
 *   · 玻璃壳：单独一层 ShaderMaterial，菲涅耳边缘 + 高光 + 随同一个 uTime 缓慢变色的虹彩边；
 *     透明、depthWrite=false、画在内层之后（renderOrder 1 → 2）。不依赖 transmission / WebGL2，
 *     小程序 canvas 只给 WebGL1 也成立。
 *
 * 约定（见 models.ts）：root 原点 = 包围盒中心；update(t, exitProgress) 只改材质 uniform，
 * 不动 root 的 position/scale/rotation；相机 / 灯光 / 环境由共享舞台给。**不自转** ——
 * 用户要的是「正面视角」，动态全交给环内流动的渐变。
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  ShaderMaterial,
} from './three-bundle'
import type { FlashiesModel } from './models'

const TAU = Math.PI * 2
/** 沿 ∞ 的一圈采样数（决定曲率与玻璃边缘顺滑度）。 */
export const INFINITY_PATH_SEGMENTS = 240
/** 截面一圈采样数。 */
export const INFINITY_CROSS_SEGMENTS = 20
const HALF_WIDTH = 0.2051
const HALF_DEPTH = 0.1
/**
 * ∞ 中心线的 y 谐波系数（相对 x 幅度 = 1）——拟合参考图得到：
 * B0=0.85587 / B1=−0.25716 / B2=0.05728。
 */
const B0 = 0.855867
const B1 = -0.25716
const B2 = 0.057284
/** 交叉处前后错开的 z 幅度：t≈π/2 那段在后面（−Z_SEP）、t≈3π/2 那段在前面（+Z_SEP）。 */
export const INFINITY_Z_SEP = 0.06
/** 超椭圆指数：1=椭圆，越小越方；0.55 = 圆角玻璃带（不是方条，也不是圆管）。 */
const CROSS_POWER = 0.55
/** 内层「液体」相对外壳的截面缩放（留出可见的玻璃厚度）。 */
const LIQUID_SCALE = 0.82

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const sgnPow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p)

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
 * 沿 ∞ 扫掠一条圆角玻璃带。`crossScale` 用于内层（小于 1，缩在玻璃壳里面）。
 * 返回的 BufferGeometry 还没有居中（调用方用外层的 bbox 统一 translate）。
 */
export function buildInfinityGeometry(crossScale = 1) {
  const N = INFINITY_PATH_SEGMENTS
  const M = INFINITY_CROSS_SEGMENTS
  const pos = new Float32Array(N * M * 3)
  let k = 0

  for (let i = 0; i < N; i++) {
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
     *   side = T × Z（大致是画面内的法线方向）；
     *   bin   = side × T（大致是 +Z，即朝相机的那一维）。
     */
    let sx = ty
    let sy = -tx
    let sz = 0
    const sl = Math.hypot(sx, sy, sz) || 1
    sx /= sl; sy /= sl; sz /= sl
    const bx = sy * tz - sz * ty
    const by = sz * tx - sx * tz
    const bz = sx * ty - sy * tx

    for (let j = 0; j < M; j++) {
      const a = (j / M) * TAU
      const ca = sgnPow(Math.cos(a), CROSS_POWER) * HALF_WIDTH * crossScale
      const cb = sgnPow(Math.sin(a), CROSS_POWER) * HALF_DEPTH * crossScale
      pos[k] = p[0] + sx * ca + bx * cb
      pos[k + 1] = p[1] + sy * ca + by * cb
      pos[k + 2] = p[2] + sz * ca + bz * cb
      k += 3
    }
  }

  /**
   * 先算**闭合拓扑**（N×M，首尾共用顶点）的法线 → 平滑无缝。
   * ⚠️ 但 uv 不能在闭合拓扑上直接用：i=N-1 的 u=.9958，跨回 i=0 的 u=0 时插值会
   *    在 seam 那一格横穿整段 0→1 ⇒ 可见的一条亮线（预演实拍抓到的第一版 bug）。
   * ⇒ 再把 seam 复制一排顶点（(N+1)×(M+1)），uv 用 0→1 连续；法线从闭合拓扑抄。
   */
  const base = new BufferGeometry()
  base.setAttribute('position', new BufferAttribute(pos, 3))
  const idx = []
  for (let i = 0; i < N; i++) {
    const ni = (i + 1) % N
    for (let j = 0; j < M; j++) {
      const nj = (j + 1) % M
      const a = i * M + j
      const b = ni * M + j
      const c = ni * M + nj
      const d = i * M + nj
      // 绕序与中心线的方向一致 → computeVertexNormals 得到朝外的法线
      idx.push(a, b, c, a, c, d)
    }
  }
  base.setIndex(idx)
  base.computeVertexNormals()
  const baseN = base.attributes.normal

  const W = M + 1
  const count = (N + 1) * W
  const outPos = new Float32Array(count * 3)
  const outNor = new Float32Array(count * 3)
  const outUv = new Float32Array(count * 2)
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= M; j++) {
      const src = (i % N) * M + (j % M)
      const dst = i * W + j
      outPos[dst * 3] = pos[src * 3]
      outPos[dst * 3 + 1] = pos[src * 3 + 1]
      outPos[dst * 3 + 2] = pos[src * 3 + 2]
      outNor[dst * 3] = baseN.getX(src)
      outNor[dst * 3 + 1] = baseN.getY(src)
      outNor[dst * 3 + 2] = baseN.getZ(src)
      outUv[dst * 2] = i / N
      outUv[dst * 2 + 1] = j / M
    }
  }
  const outIdx = []
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * W + j
      const b = (i + 1) * W + j
      const c = (i + 1) * W + j + 1
      const d = i * W + j + 1
      outIdx.push(a, b, c, a, c, d)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(outPos, 3))
  geo.setAttribute('normal', new BufferAttribute(outNor, 3))
  geo.setAttribute('uv', new BufferAttribute(outUv, 2))
  geo.setIndex(outIdx)
  try { base.dispose() } catch (e) { /* not uploaded yet */ }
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

/** 玻璃里面的流动渐变：红 → 紫 → 蓝 → 青，沿 u（绕 ∞ 一圈）推着走。 */
const LIQUID_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  float around = vUv.x * 6.2831853;
  float wave = sin(around * 2.0 - uTime * 1.35 + 0.6 * sin(vUv.y * 6.2831853 + uTime * 0.45));
  float t = smoothstep(-0.75, 0.75, wave);
  vec3 red = vec3(1.0, 0.12, 0.34);
  vec3 purple = vec3(0.58, 0.16, 0.98);
  vec3 blue = vec3(0.08, 0.34, 1.0);
  vec3 cyan = vec3(0.22, 0.82, 1.0);
  vec3 col = mix(blue, purple, 0.5 + 0.5 * sin(around - uTime * 0.7));
  col = mix(col, red, t);
  // 细亮带（随流动往前扫）
  float streak = pow(max(0.0, sin(around * 3.0 + uTime * 1.9)), 6.0);
  col = mix(col, cyan, 0.22 + 0.35 * streak);
  // 截面中段亮一点，边缘压暗 → 液体有厚度
  // 用周期函数（|cos|）而不是 1-|2v-1|：后者在 v=0/1 的截面 seam 不连续
  float across = abs(cos(vUv.y * 6.2831853));
  col *= 0.78 + 0.34 * across;
  gl_FragColor = vec4(col, uFade);
}
`

/** 玻璃壳：菲涅耳边缘 + 高光 + 慢慢流动的虹彩边色；不写深度（让里面那层透出来）。 */
const GLASS_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  float facing = abs(dot(N, V));
  float fres = pow(1.0 - clamp(facing, 0.0, 1.0), 2.2);
  vec3 L = normalize(vec3(-0.35, 0.55, 0.76));
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float spec = pow(ndh, 48.0);
  float sheen = pow(ndh, 8.0) * 0.18;
  float shift = 0.5 + 0.5 * sin(vUv.x * 6.2831853 * 2.0 - uTime * 0.62);
  vec3 rim = mix(vec3(0.50, 0.84, 1.0), vec3(1.0, 0.52, 0.82), shift);
  vec3 col = rim * (0.55 + 0.90 * fres) + vec3(1.0) * (spec + sheen);
  float a = (0.035 + 0.55 * fres + 0.50 * spec + 0.18 * sheen) * uFade;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
}
`

export interface Infinity3DModel extends FlashiesModel {}

export function createInfinity3DModel(): Infinity3DModel {
  const root = new Group()
  const outerGeo = buildInfinityGeometry(1)
  outerGeo.computeBoundingBox()
  const bb = outerGeo.boundingBox
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const cz = (bb.min.z + bb.max.z) / 2
  outerGeo.translate(-cx, -cy, -cz)

  const innerGeo = buildInfinityGeometry(LIQUID_SCALE)
  innerGeo.translate(-cx, -cy, -cz)

  const liquid = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: LIQUID_FRAG,
    transparent: true,
    depthWrite: true,
  })
  const innerMesh = new Mesh(innerGeo, liquid)
  innerMesh.renderOrder = 1
  root.add(innerMesh)

  const glass = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: GLASS_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  })
  const outerMesh = new Mesh(outerGeo, glass)
  outerMesh.renderOrder = 2
  root.add(outerMesh)

  const bounds = {
    width: bb.max.x - bb.min.x,
    height: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  }

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const fade = 1 - clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    liquid.uniforms.uTime.value = t
    glass.uniforms.uTime.value = t
    liquid.uniforms.uFade.value = fade
    glass.uniforms.uFade.value = fade
  }

  const dispose = () => {
    try { outerGeo.dispose?.() } catch (e) { /* best-effort */ }
    try { innerGeo.dispose?.() } catch (e) { /* best-effort */ }
    try { liquid.dispose?.() } catch (e) { /* best-effort */ }
    try { glass.dispose?.() } catch (e) { /* best-effort */ }
  }

  update(0)
  return { root, bounds, update, dispose }
}
