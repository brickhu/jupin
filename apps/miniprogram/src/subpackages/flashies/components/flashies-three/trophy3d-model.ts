// @ts-nocheck -- vendored three.js build is JS-only; this module keeps the scene code close to the WebGL preview.
/**
 * ⭐ 排名提示 · 3D 奖杯（程序化代码几何，不加载任何 GLB）。
 *
 * 基准：旧版参考 GLB 的几何/分段/材质参数（GLB 已随旧组件清退，运行时不再读取）。
 *   · 杯身 / 颈圈 / 底座：LatheGeometry（SplineCurve 轮廓，杯 24 采样 × 30 段，底座 24 采样 × 26 段）；
 *     双耳 TorusGeometry(80,20,9,22)；底座米色圆盘 CircleGeometry(146,32)；
 *     五角星 ExtrudeGeometry（大圆角 + 厚倒角，bevelSegments 2 / curveSegments 4）。
 *   · 材质：全为 MeshStandardMaterial（无 clearcoat）——杯 0xdd7a43/.55、耳 0xe4c736/.56、
 *     星 0xebd243/.52、底座 0xe4c333/.48、米色底 0xe0c2a8/.84，metalness 0。
 *   · 尺寸：包围盒归一化到高 433.124（= 旧程序化模型高度，共享舞台 fit 不变），root 原点＝包围盒中心。
 *   · 动画：从 t=0 起绕 Y 轴匀速 1.05 rad/s 自转（无弹入缩放、**没有金色闪星**）；exitProgress 只做材质淡出。
 *     初始相位对齐参考 hold-2 实拍帧（该帧约转 218°，共享舞台的 hold-2 约在挂载后 2.8s）：
 *     `TROPHY3D_SPIN_PHASE = 0.86 rad`，于是定格时的星星位置（左侧）与参考帧一致。
 *     奖杯没有地面投影（地面只给 flame），不建影子。
 *
 * 用法（约定见 models.ts）：`createTrophy3DModel()` 只产出几何 `root` / 材质 / `update(t)`，
 * 可加入共享 Three.Scene；渲染器 / 相机 / 灯光 / 环境由 shared-stage 统一提供。
 *
 * ⚠️ 实测微信开发者工具的 Canvas#getContext 只接受 'webgl'（不接受 'webgl2'），
 *    所以 vendor 用 Three.js **r162**（最后一个仍支持 WebGL1 的版本）；别再升到 r163+。
 */
import { CircleGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Shape, SplineCurve, TorusGeometry, Vector2, Vector3 } from './three-bundle'
import type { FlashiesModel } from './models'

/** 图标自转：从拿到场景起匀速 1.05 rad/s，无加速段 */
export const TROPHY3D_SPIN_SPEED = 1.05
/** 初始自转相位（rad）：对齐参考 hold-2 实拍帧的朝向（见文件头） */
export const TROPHY3D_SPIN_PHASE = 0.86
/** 奖杯原始几何统一缩到 0.82（与 GLB 归一化后的比例一致：宽 423.94 / 高 433.124） */
export const TROPHY3D_ART_SCALE = 0.82

const clamp01 = (v) => Math.min(1, Math.max(0, v))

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

export interface Trophy3DModel extends FlashiesModel {}

export function createTrophy3DModel(): Trophy3DModel {
  const root = new Group()
  const art = new Group()
  root.add(art)

  /** 几何先按设计稿原始坐标建在 trophy 里，量完包围盒后再平移，使 art 原点 = 包围盒中心 */
  const trophy = new Group()
  art.add(trophy)

  /** 与 GLB 一致的 MeshStandardMaterial（无 clearcoat）；envMapIntensity 是共享场景的灯光适配，不在 GLB 里 */
  const orange = new MeshStandardMaterial({ color: 0xdd7a43, roughness: 0.55, metalness: 0.0, envMapIntensity: 0.42 })
  const yellow = new MeshStandardMaterial({ color: 0xe4c736, roughness: 0.56, metalness: 0.0, envMapIntensity: 0.42 })
  const paleYellow = new MeshStandardMaterial({ color: 0xebd243, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.42 })
  const baseYellow = new MeshStandardMaterial({ color: 0xe4c333, roughness: 0.48, metalness: 0.0, envMapIntensity: 0.42 })
  const beige = new MeshStandardMaterial({ color: 0xe0c2a8, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.42 })
  const finishMats = [orange, yellow, paleYellow, baseYellow, beige]

  function smoothProfile(points, samples = 24) {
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
  const cupGeo = new LatheGeometry(smoothProfile(cupPoints, 24), 30)
  const cup = new Mesh(cupGeo, orange)
  cup.castShadow = true
  cup.receiveShadow = true
  trophy.add(cup)

  // Two round tube handles, centred on the sides of the cup (most of the inner half hides in the bowl).
  for (const sx of [-1, 1]) {
    const hgeo = new TorusGeometry(80, 20, 9, 22)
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
  const baseGeo = new LatheGeometry(smoothProfile(basePoints), 26)
  const base = new Mesh(baseGeo, baseYellow)
  base.castShadow = true
  base.receiveShadow = true
  trophy.add(base)

  // Beige underside visible when seen a touch from below.
  const beigeDisk = new Mesh(new CircleGeometry(146, 32), beige)
  beigeDisk.rotation.x = Math.PI / 2
  beigeDisk.position.set(0, -234.2, 0)
  beigeDisk.receiveShadow = true
  trophy.add(beigeDisk)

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
    depth: 12, bevelEnabled: true, bevelThickness: 6.5, bevelSize: 7.0, bevelSegments: 2, curveSegments: 4,
  })
  const star = new Mesh(starGeo, paleYellow)
  star.position.set(39.5, 156, 158)
  star.castShadow = true
  star.receiveShadow = true
  trophy.add(star)

  /** 原始坐标包围盒 → 把杯体平移到 -center，art 绕原点自转 = 绕视觉中心 */
  root.updateMatrixWorld(true)
  const raw = measureGroup(trophy)
  trophy.position.set(-raw.center[0], -raw.center[1], -raw.center[2])

  const bounds = {
    width: raw.width * TROPHY3D_ART_SCALE,
    height: raw.height * TROPHY3D_ART_SCALE,
    depth: raw.depth * TROPHY3D_ART_SCALE,
  }
  const update = (time, exitProgress = 0) => {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    const fade = 1 - exit
    art.scale.setScalar(TROPHY3D_ART_SCALE)
    /** 从拿到场景起就绕 Y 轴匀速自转（没有弹入缩放/加速段） */
    art.rotation.y = t * TROPHY3D_SPIN_SPEED + TROPHY3D_SPIN_PHASE

    const transparent = fade < 1
    for (const mat of finishMats) {
      if (mat.transparent !== transparent) mat.transparent = transparent
      mat.opacity = fade
    }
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
  return { root, bounds, update, dispose }
}
