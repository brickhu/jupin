// @ts-nocheck -- vendored three.js is JS-only; 这个模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 无限能量激活 flash 的 3D 图标：**一整只圆润的玻璃 ∞ 环，玻璃本身里流着红蓝渐变，绕 Y 轴自转**。
 *
 * 形状按用户 2026-12-18 的参考图**按像素拟合**（纯程序化几何，不加载 GLB）：
 *   · 参考图外包围盒 489 × 254 px（宽:高 = 1.93），带宽 84 px，左右两个洞各 109 × 87 px、洞心 x = ±106 px。
 *     中心线 = Gerono 族的谐波修正 `x = cos t`、`y = (B0 + B1·cos2t + B2·cos4t)·sin t·cos t`，
 *     扫半宽 0.2051 的带 → 与参考 mask 的 IoU 0.984（B0/B1/B2 见下）。
 *   · 交叉点就是原点（t = π/2、3π/2）；两段在 z 上错开 `Z_SEP`：
 *     左上→右下（t≈3π/2）那段在前、左下→右上那段在后，与参考图的叠压一致。
 *   · 截面是**圆润的圆角带**（超椭圆功率 0.62、半宽 0.2051、半厚 0.15）：一个平滑闭合网格 + 平滑法线。
 *     ⚠️ 不是「菱形硬棱」——2026-12-18 用户实拍反馈「边角太锐利，感觉能割手」；硬棱那版（4 条切面 strip）已废。
 *   · **只有一层玻璃体**（没有「外壳 + 内芯」两层 —— 用户：「玻璃和内部的彩色材质完全割裂了…圆环本身就是玻璃」）：
 *     红/紫/蓝/青的渐变沿 uv.x 用 uTime 连续流动（截面方向带点流动感），材质本身按玻璃打光：
 *     上方主光 + 右前补光（与饼干同一套棚灯方向：models.createFlashiesLighting）+ 掠射泛白 + 高光；
 *     微透（alpha 0.88→1.0 掠射）：交叉处能透出后面那段，更像玻璃。
 *   · **自转**：update 里 `art.rotation.y = t * INFINITY_SPIN_SPEED`（转 art 组，不动 root）。
 *   · **柔影**：不使用 cast/receiveShadow 的真实阴影（墙地地平线和模型裁切区会把硬影切成两段）；
 *     改为独立的墙面柔光层，固定在不自转的 root 上、随槽位一起移动，避免随图标动画容器裁切。
 *   · **画面位置**：正面机位比通用机位离相机近 ~17% → shared-stage 的 slotFor 对 infinity 按距离比缩 fit，
 *     屏幕宽度 = 65% 画框（与饼干同款），垂直中心同锚点。
 *   · 不依赖 transmission / WebGL2（小程序 canvas 只给 WebGL1 也成立）。
 *
 * 约定（见 models.ts）：root 原点 = 包围盒中心；update(t, exitProgress) 只改 uniform 与 art 旋转，
 * 不动 root 的 position/scale/rotation；相机 / 灯光 / 环境由共享舞台给。
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
} from './three-bundle'
import type { FlashiesModel } from './models'

const TAU = Math.PI * 2
/** 沿 ∞ 的一圈采样数（决定曲率与玻璃边缘顺滑度）。 */
export const INFINITY_PATH_SEGMENTS = 240
/** 截面一圈采样数。 */
export const INFINITY_CROSS_SEGMENTS = 24
/** 带在画面内的半宽（相对 x 幅度 = 1）。 */
const HALF_WIDTH = 0.2051
/** 截面半厚（z）。 */
const HALF_DEPTH = 0.15
/** 超椭圆功率：1 = 椭圆；<1 更接近圆角带（0.62 = 圆润的玻璃带，不锐利）。 */
export const INFINITY_CROSS_POWER = 0.62
/**
 * ∞ 中心线的 y 谐波系数（相对 x 幅度 = 1）——拟合参考图得到：
 * B0=0.85587 / B1=−0.25716 / B2=0.05728。
 */
const B0 = 0.855867
const B1 = -0.25716
const B2 = 0.057284
/** 交叉处前后错开的 z 幅度：t≈π/2 那段在后面（−Z_SEP）、t≈3π/2 那段在前面（+Z_SEP）。 */
export const INFINITY_Z_SEP = 0.06
/** 自转速度（rad/s）：整只 ∞ 绕 Y 轴匀速转（与奖杯同一套做法）。 */
export const INFINITY_SPIN_SPEED = 0.9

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
 * 沿 ∞ 扫掠一条**圆角截面**的玻璃带：一个闭合网格 (N+1)×(M+1)，平滑法线（computeVertexNormals）。
 * ⚠️ seam 两排顶点（i=0 与 i=N）位置重合，但各只有一个方向相邻 → 法线差半格；把 i=N 那排抄成 i=0 的
 *    法线，接缝处才完全连续（uv.x 仍 0→1 连续）。⚠️ 不要做硬棱（上一版 4 面 strip → 边角割手）。
 * 返回的 BufferGeometry 还没有居中（调用方用外层的 bbox 统一平移）。
 */
export function buildInfinityGeometry() {
  const N = INFINITY_PATH_SEGMENTS
  const M = INFINITY_CROSS_SEGMENTS
  const W = M + 1
  const pos = new Float32Array((N + 1) * W * 3)
  const uv = new Float32Array((N + 1) * W * 2)
  let k = 0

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
     *   side = T × Z（画面内的法线方向，带的「宽」）；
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

    for (let j = 0; j <= M; j++) {
      const a = (j / M) * TAU
      // 圆角截面（超椭圆）：功率 0.62，边缘圆润
      const ca = sgnPow(Math.cos(a), INFINITY_CROSS_POWER) * HALF_WIDTH
      const cb = sgnPow(Math.sin(a), INFINITY_CROSS_POWER) * HALF_DEPTH
      pos[k] = p[0] + sx * ca + bx * cb
      pos[k + 1] = p[1] + sy * ca + by * cb
      pos[k + 2] = p[2] + sz * ca + bz * cb
      const q = (i * W + j) * 2
      uv[q] = i / N
      uv[q + 1] = j / M
      k += 3
    }
  }

  const idx = []
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * W + j
      const b = (i + 1) * W + j
      const c = (i + 1) * W + j + 1
      const d = i * W + j + 1
      idx.push(a, b, c, a, c, d)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()

  // seam 法线抄成同一份（否则 t=0 最右点有一条细微接缝）
  const nor = geo.attributes.normal
  for (let j = 0; j <= M; j++) {
    const a = j
    const b = N * W + j
    nor.setXYZ(b, nor.getX(a), nor.getY(a), nor.getZ(a))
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
 * ⭐ 玻璃体（**唯一一层表面**）：红/紫/蓝/青沿环循环流动 + 玻璃打光。
 *   · 打光方向跟饼干同一套棚灯（models.createFlashiesLighting，世界/视图近似同向：相机只俯 9°）：
 *     主光 L1 = (0, 3.04, 1.6)（正上前方），补光 L2 = (1.72, 0.32, 2.48)（右前）。
 *   · 颜色是「玻璃里的色」：正对相机的地方色最浓；掠射角（圆润边缘）泛白变浅（菲涅耳）→ 玻璃边缘；
 *     高光来自主光。
 *   · 没有第二层内芯：流动的颜色就在这一层玻璃体里（用户 2026-12-18：「圆环本身就是玻璃」）。
 */
const GLASS_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  float around = vUv.x * 6.2831853;
  float f = around - uTime * 0.9;
  // ⚠️ 相位里只能出现 around 的整数倍频率（否则 u 的 0↔1 seam 处不连续 → 接缝一条硬线）
  float v = vUv.y;
  float wobble = 0.5 * sin(v * 6.2831853 + uTime * 0.5 + f);
  float s = 0.5 + 0.5 * sin(f + wobble);
  float s2 = 0.5 + 0.5 * sin(f + 2.4 + wobble * 0.6);
  vec3 red = vec3(1.0, 0.08, 0.24);
  vec3 pink = vec3(1.0, 0.28, 0.55);
  vec3 blue = vec3(0.05, 0.26, 1.0);
  vec3 cyan = vec3(0.22, 0.78, 1.0);
  vec3 base = mix(red, pink, smoothstep(0.55, 1.0, s));
  base = mix(base, blue, smoothstep(0.30, 0.95, s2));
  base = mix(base, cyan, 0.20 * max(0.0, sin(f * 2.0 + 1.0)));
  // 截面上的浓度起伏（玻璃里色彩深浅）
  base *= 0.86 + 0.22 * abs(cos(v * 6.2831853));

  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  vec3 L1 = normalize(vec3(0.0, 3.04, 1.6));
  vec3 L2 = normalize(vec3(1.72, 0.32, 2.48));
  float ndl1 = max(dot(N, L1), 0.0);
  float ndl2 = max(dot(N, L2), 0.0);
  float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.2);

  // 玻璃体：主体颜色 + 棚灯明暗
  vec3 col = base * (0.55 + 0.62 * ndl1 + 0.28 * ndl2);
  // 掠射边缘泛白变浅（圆润玻璃的边，不是硬描边）
  vec3 milky = mix(base, vec3(0.88, 0.94, 1.0), 0.62);
  col = mix(col, milky * (0.62 + 0.50 * ndl1), fres * 0.72);
  // 主光高光（玻璃表面反光）
  vec3 H1 = normalize(L1 + V);
  float spec = pow(max(dot(N, H1), 0.0), 70.0);
  col += vec3(1.0, 0.98, 0.96) * spec * 0.75;
  // 补光柔光
  vec3 H2 = normalize(L2 + V);
  float sheen = pow(max(dot(N, H2), 0.0), 12.0) * 0.14;
  col += vec3(1.0) * sheen;
  // 玻璃的透：中心微透（看得见背景一点点），边缘泛白更实
  float alpha = 0.88 + 0.12 * fres;
  gl_FragColor = vec4(col, alpha * uFade);
}
`

export interface Infinity3DModel extends FlashiesModel {}

export function createInfinity3DModel(): Infinity3DModel {
  const root = new Group()
  /** 自转组：几何都在它下面（update 只转它；root 的 position/scale 归舞台） */
  const art = new Group()
  root.add(art)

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
  mesh.castShadow = false
  art.add(mesh)

  const bounds = {
    width: bb.max.x - bb.min.x,
    height: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  }

  /**
   * 柔和的墙面接触光：用径向渐变 alpha 的贴图替代真实投影，避免墙地地平线和动画容器形成硬切口。
   * 平面挂在 root 而非 art：不随 ∞ 自转，但随槽位移动；离场时与模型一起淡出。
   */
  const SHADOW_OPACITY = 0.14
  const SHADOW_PLANE_Z = -0.30
  const shadowCanvas = typeof wx !== 'undefined' && wx.createOffscreenCanvas
    ? wx.createOffscreenCanvas({ type: '2d', width: 128, height: 128 })
    : null
  const shadowTexture = shadowCanvas ? new CanvasTexture(shadowCanvas) : null
  if (shadowCanvas) {
    const ctx = shadowCanvas.getContext('2d')
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
    gradient.addColorStop(0, 'rgba(20, 14, 34, 0.42)')
    gradient.addColorStop(0.42, 'rgba(20, 14, 34, 0.20)')
    gradient.addColorStop(1, 'rgba(20, 14, 34, 0)')
    ctx.clearRect(0, 0, 128, 128)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
    shadowTexture.needsUpdate = true
  }
  const shadowMat = new MeshBasicMaterial({
    color: 0x502c8e,
    map: shadowTexture,
    transparent: true,
    opacity: SHADOW_OPACITY,
    depthWrite: false,
    depthTest: false,
  })
  const shadowPlane = new Mesh(new PlaneGeometry(3.0, 2.2), shadowMat)
  shadowPlane.position.set(0, -0.18, SHADOW_PLANE_Z)
  shadowPlane.renderOrder = -10
  root.add(shadowPlane)

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const fade = 1 - clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    mat.uniforms.uTime.value = t
    mat.uniforms.uFade.value = fade
    shadowMat.opacity = SHADOW_OPACITY * fade
    /** ⭐ 形状自己匀速绕 Y 轴转（从拿到场景的那一拍起） */
    art.rotation.y = t * INFINITY_SPIN_SPEED
  }

  const dispose = () => {
    try { geo.dispose?.() } catch (e) { /* best-effort */ }
    try { mat.dispose?.() } catch (e) { /* best-effort */ }
    try { shadowPlane.geometry.dispose?.() } catch (e) { /* best-effort */ }
    try { shadowMat.dispose?.() } catch (e) { /* best-effort */ }
    try { shadowTexture?.dispose?.() } catch (e) { /* best-effort */ }
  }

  update(0)
  return { root, bounds, update, dispose }
}
