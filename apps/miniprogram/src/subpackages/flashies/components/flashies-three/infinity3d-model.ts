// @ts-nocheck -- vendored three.js is JS-only; 这个模型与其它程序化模型同一约定（见 models.ts）
/**
 * ⭐ 无限能量激活 flash 的 3D 图标：**菱形截面的玻璃 ∞ 管，里面红蓝液体循环流动，整体自转**。
 *
 * 形状按用户 2026-12-18 的参考图**按像素拟合**（纯程序化几何，不加载 GLB）：
 *   · 参考图里外包围盒 489 × 254 px（宽:高 = 1.93），带宽 84 px，左右两个洞各 109 × 87 px、洞心 x = ±106 px。
 *     中心线 = Gerono 族的谐波修正 `x = cos t`、`y = (B0 + B1·cos2t + B2·cos4t)·sin t·cos t`，
 *     扫半宽 0.2051 的带 → 与参考 mask 的 IoU 0.984（B0/B1/B2 见下）。
 *   · 交叉点就是原点（t = π/2、3π/2）；两段在 z 上错开 `Z_SEP`：
 *     左上→右下（t≈3π/2）那段在前、左下→右上那段在后，与参考图的叠压一致。
 *   · 截面是**菱形**（四个尖面 side=±W / z=±D），几何按「4 条切面 strip」建：面内沿 t 共享顶点 →
 *     平滑，棱线处各面独立 → 硬棱；uv.y 绕截面走满一圈（(f+r)/4）。
 *   · **两层**（用户 2026-12-18：「柱状是玻璃质感，红色蓝色液体在这个容器中循环流动」）：
 *       inner = 液体（0.8 倍截面，不透明；红/紫/蓝/青沿 uv.x 用 uTime 循环流动，截面方向带晃动）
 *       outer = 玻璃外壳（透明 · 菲涅耳掠射泛白 · 高光 · 双面 · depthWrite=false，renderOrder 2 → 画在液体后）
 *     ⚠️ 玻璃的 alpha 从 0.035 起步：正视几乎透明（看到里面的液体），只有掠射边缘才亮一点 ——
 *     不是一圈实线描边（上一版被用户指「为什么非要周围放一个边线」）。
 *   · **自转**：update 里 `art.rotation.y = t * INFINITY_SPIN_SPEED`（Y 轴匀速，和奖杯一个做法：
 *     转的是 art 组，不是 root；root 的 position/scale 归共享舞台）。
 *   · **厚度**：菱形截面半厚 0.16（总厚 0.32，带宽 0.41）；液体着色器带 N·L 明暗（否则转起来像纸片）。
 *   · **空间阴影**：共享主光（VSM）→ ShadowMaterial 接收面竖在身后当背景墙（水平地面在 9° 俯角的相机下看不到）。
 *   · 不依赖 transmission / WebGL2（小程序 canvas 只给 WebGL1 也成立）。
 *
 * 约定（见 models.ts）：root 原点 = 包围盒中心；update(t, exitProgress) 只改 uniform 与 art 旋转，
 * 不动 root 的 position/scale/rotation；相机 / 灯光 / 环境由共享舞台给。
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  ShadowMaterial,
  ShaderMaterial,
} from './three-bundle'
import type { FlashiesModel } from './models'

const TAU = Math.PI * 2
/** 沿 ∞ 的一圈采样数（决定曲率顺滑度）。 */
export const INFINITY_PATH_SEGMENTS = 240
/** 菱形截面的一圈采样数（20：恰好让 4 个尖角都落在采样点上）。 */
export const INFINITY_CROSS_SEGMENTS = 20
/** 带在画面内的半宽（相对 x 幅度 = 1）。 */
const HALF_WIDTH = 0.2051
/** 菱形截面的半厚（z）：从中棱到两侧边缘（加厚到 .16 —— 要能看出「有厚度」，转起来才像立体的柱）。 */
const HALF_DEPTH = 0.16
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
export function buildInfinityGeometry(crossScale = 1) {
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
        const ca = Math.cos(a) * HALF_WIDTH * crossScale
        const cb = Math.sin(a) * HALF_DEPTH * crossScale
        pos.push(p[0] + sx * ca + bx * cb, p[1] + sy * ca + by * cb, p[2] + sz * ca + bz * cb)
        uv.push(i / N, (f + r) / CORNERS)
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
 * ⭐ 玻璃外壳：**透明**的玻璃管壁（不是实心色块）。
 *   · 正视几乎透明（让里面的液体透出来）；掠射（边缘）才泛白 —— 这是菲涅耳玻璃，不再是「描边线」。
 *   · 白色高光 + 顺光渐变；alpha = 0.05 起，最大 0.8。
 *   · 不写深度（depthWrite=false），画在液体之后（renderOrder 2）；
 *     double side —— 背面也要能看到，才有「管壁两层」的玻璃厚度。
 */
const GLASS_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(vV);
  float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - facing, 3.2);
  vec3 L = normalize(vec3(-0.42, 0.66, 0.62));
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float spec = pow(ndh, 56.0);
  float sheen = pow(ndh, 10.0) * 0.16;
  vec3 col = mix(vec3(0.62, 0.78, 1.0), vec3(1.0), fres) + vec3(1.0) * spec;
  float a = (0.035 + 0.26 * fres + 0.85 * spec + sheen) * uFade;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
}
`

/**
 * ⭐ 玻璃管里的**红蓝液体**：沿 u（绕 ∞ 一圈）一直循环流动，截面方向带一点晃动。
 * 同一套波形里红 → 紫 → 蓝 → 青走成一个环；`uTime` 让它们一直往前跑（没有停顿）。
 */
const LIQUID_FRAG = `
uniform float uTime;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

void main() {
  float around = vUv.x * 6.2831853;
  float f = around - uTime * 0.9;
  // ⚠️ wobble 的相位里只能出现 around 的整数倍频率（否则 u 的 0↔1 seam 处不连续 → 接缝一条硬线）
  float v = vUv.y * 2.0;
  float wobble = 0.55 * sin(v * 6.2831853 + uTime * 0.5 + f);
  float s = 0.5 + 0.5 * sin(f + wobble);
  float s2 = 0.5 + 0.5 * sin(f + 2.4 + wobble * 0.6);
  vec3 red = vec3(1.0, 0.08, 0.22);
  vec3 pink = vec3(1.0, 0.25, 0.55);
  vec3 blue = vec3(0.04, 0.24, 1.0);
  vec3 cyan = vec3(0.18, 0.72, 1.0);
  vec3 col = mix(red, pink, smoothstep(0.6, 1.0, s));
  col = mix(col, blue, smoothstep(0.35, 0.95, s2));
  col = mix(col, cyan, 0.25 * max(0.0, sin(f * 2.0 + 1.0)));
  // 液体也有厚度：菱形切面的法线吃光（不给明暗的话，转起来只是一块平色 → 看着「没厚度」）
  vec3 N = normalize(vN);
  vec3 L = normalize(vec3(-0.42, 0.66, 0.62));
  float ndl = max(dot(N, L), 0.0);
  float shade = 0.40 + 0.70 * ndl + 0.16 * abs(cos(v * 6.2831853));
  gl_FragColor = vec4(col * shade, uFade);
}
`

/** 自转速度（rad/s）：整只 ∞ 绕 Y 轴匀速转（与奖杯同一套做法：转 art，不动 root）。 */
export const INFINITY_SPIN_SPEED = 0.9

export interface Infinity3DModel extends FlashiesModel {}

export function createInfinity3DModel(): Infinity3DModel {
  const root = new Group()
  /** 自转组：所有几何都在它下面，update 只转它（不用 root，root 的 position/scale 归舞台） */
  const art = new Group()
  root.add(art)

  /** 玻璃外壳（外层，稍大） */
  const outerGeo = buildInfinityGeometry(1)
  outerGeo.computeBoundingBox()
  const bb = outerGeo.boundingBox
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const cz = (bb.min.z + bb.max.z) / 2
  outerGeo.translate(-cx, -cy, -cz)

  /** 里面的液体（内层，缩一圈 → 管壁有厚度） */
  const innerGeo = buildInfinityGeometry(0.8)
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
  innerMesh.castShadow = true
  art.add(innerMesh)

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
  outerMesh.castShadow = true
  art.add(outerMesh)

  const bounds = {
    width: bb.max.x - bb.min.x,
    height: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  }

  /**
   * ⭐ 空间里的阴影（用户 2026-12-18：「这个形状透视到空间中没有阴影？」）：
   *   共享舞台的主光是 VSM 带阴影的（models.createFlashiesLighting 的 key.castShadow）。
   *   ⚠️ 不能放「水平地面」：flash 相机几乎是平视（俯角 9.2°），水平面侧过来只剩一条线
   *      （实测：shadow 被 ∞ 自己挡住 / 只露一条缝）。⇒ 把 ShadowMaterial 平面**竖在 ∞ 后面**
   *      当背景墙（z = -0.25）：主光从上前方来，投出的影子落在图标下方一点（≈ 下移 0.38）。
   *   ⚠️ 挂在 root（不转）而不是 art：墙不跟着 ∞ 转。
   *   ⚠️ 淡出时 shadowMat.opacity 跟着 1→0。
   */
  const SHADOW_OPACITY = 0.34
  const shadowMat = new ShadowMaterial({ opacity: SHADOW_OPACITY, transparent: true, depthWrite: false })
  const shadowPlane = new Mesh(new PlaneGeometry(4.2, 3.2), shadowMat)
  shadowPlane.position.set(0, -0.25, -0.25)
  shadowPlane.receiveShadow = true
  shadowPlane.renderOrder = -10
  root.add(shadowPlane)

  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const fade = 1 - clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    liquid.uniforms.uTime.value = t
    glass.uniforms.uTime.value = t
    liquid.uniforms.uFade.value = fade
    glass.uniforms.uFade.value = fade
    shadowMat.opacity = SHADOW_OPACITY * fade
    /** ⭐ 形状自己匀速转（Y 轴）—— 与奖杯一样，从拿到场景的那一拍起 */
    art.rotation.y = t * INFINITY_SPIN_SPEED
  }

  const dispose = () => {
    try { outerGeo.dispose?.() } catch (e) { /* best-effort */ }
    try { innerGeo.dispose?.() } catch (e) { /* best-effort */ }
    try { liquid.dispose?.() } catch (e) { /* best-effort */ }
    try { glass.dispose?.() } catch (e) { /* best-effort */ }
    try { shadowPlane.geometry.dispose?.() } catch (e) { /* best-effort */ }
    try { shadowMat.dispose?.() } catch (e) { /* best-effort */ }
  }

  update(0)
  return { root, bounds, update, dispose }
}
