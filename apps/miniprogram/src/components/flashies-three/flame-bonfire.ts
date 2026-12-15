// @ts-nocheck
/**
 * ⭐ 连战「篝火」· 代码几何木柴 + 浅黄石头 + 粒子火（flow-modal 的 `flame` step）。
 *
 * 两种用法（约定见 models.ts）：
 *   · `createFlameBonfireModel()` 只产出几何 `root` / 材质 / `update(t)`，可加入共享 Three.Scene；
 *     root 原点＝静止姿态（含粒子轨迹）的视觉包围盒中心，root 自身不带缩放/旋转；
 *   · `createFlameBonfire(...)` 是旧的「独立 WebGLRenderer + 正交相机」包装（ui-kit 仍在用）。
 *
 * 粒子：120 颗确定性循环火星（CPU 更新 position 缓冲）；粒子贴图来自 2D 离屏 canvas 的径向渐变。
 */
import { AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DodecahedronGeometry, DirectionalLight, Group, Mesh, MeshStandardMaterial, OrthographicCamera, Points, PointsMaterial, Scene, AdditiveBlending, SRGBColorSpace, Vector3, WebGLRenderer } from './three-bundle'
import type { FlashiesModel } from './models'

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/** 粒子活动范围（旧世界坐标：root 在原点时；x 含横向摆动、y 含 pts.position.y=20 与 20px 贴图半径余量） */
const FIRE_X = 30.5
const FIRE_MIN_Y = -5
const FIRE_MAX_Y = 167
const FIRE_Z = 14
const SPRITE_HALF = 10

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

export interface FlameBonfireModel extends FlashiesModel {}

export interface FlameBonfireScene {
  renderAt(t: number, exitProgress?: number): void
  dispose(): void
}

export function createFlameBonfireModel(): FlameBonfireModel {
  const root = new Group()
  const art = new Group()
  root.add(art)
  /** 所有内容都在旧世界坐标里建；量完包围盒后把 content 平移到 -center，art 绕原点旋转 = 绕视觉中心 */
  const content = new Group()
  art.add(content)

  const logMat = new MeshStandardMaterial({ color: 0x5c3424, roughness: .78, metalness: 0 })
  const logMat2 = new MeshStandardMaterial({ color: 0x7a4a30, roughness: .7, metalness: 0 })
  const stoneMat = new MeshStandardMaterial({ color: 0xe9d9ad, roughness: .95, metalness: 0 })
  const finishMats = [logMat, logMat2, stoneMat]

  const up = new Vector3(0, 1, 0)
  const outer = [92, 132, 98, 146, 108], inner = [12, 24, 16, 22, 14], inY = [40, 68, 48, 82, 58]
  for (let k = 0; k < 5; k++) {
    const a = k * Math.PI * 2 / 5 + .28
    const o = new Vector3(Math.cos(a) * outer[k], -112, Math.sin(a) * outer[k] * .45)
    const p = new Vector3(Math.cos(a + .18) * inner[k], inY[k], Math.sin(a + .18) * inner[k] * .45)
    const dir = p.clone().sub(o), len = dir.length()
    const mesh = new Mesh(new CylinderGeometry(8.2, 8.2, len, 7), k % 2 ? logMat : logMat2)
    mesh.quaternion.setFromUnitVectors(up, dir.normalize()); mesh.position.copy(o).add(p).multiplyScalar(.5); content.add(mesh)
  }
  const rockGeo = new DodecahedronGeometry(1, 0)
  for (let k = 0; k < 9; k++) {
    const a = k * Math.PI * 2 / 9 + .2
    const rock = new Mesh(rockGeo, stoneMat)
    rock.position.set(Math.cos(a) * 80, -88 + ((k % 2) ? 2 : -2), Math.sin(a) * 80 * .42)
    rock.scale.set(22 + (k % 3) * 3, 16 + (k % 2) * 3, 20 + (k % 3) * 2); rock.rotation.set(.3 * k, .6 * k, .2 * k); content.add(rock)
  }

  const N = 120, pos = new Float32Array(N * 3), seeds = []
  for (let i = 0; i < N; i++) { seeds.push({ x: (Math.random() - .5) * 55, z: (Math.random() - .5) * 28, t: Math.random(), s: .3 + Math.random() * .7 }) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3))
  const c2 = wx.createOffscreenCanvas({ type: '2d', width: 64, height: 64 }); const ctx = c2.getContext('2d'); const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,150,1)'); gr.addColorStop(.35, 'rgba(255,170,45,.9)'); gr.addColorStop(1, 'rgba(255,80,0,0)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64)
  const tex = new CanvasTexture(c2); tex.colorSpace = SRGBColorSpace
  const fireMat = new PointsMaterial({ map: tex, size: 20, transparent: true, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: false })
  const pts = new Points(g, fireMat); pts.position.y = 20; content.add(pts)

  /** 静止姿态包围盒 = 木柴/石头真实 mesh 包围盒 ∪ 粒子轨迹（另加 20px 贴图半径余量） */
  const meshBox = measureGroup(content)
  const rawMin = [
    Math.min(meshBox.min[0], -(FIRE_X + SPRITE_HALF)),
    Math.min(meshBox.min[1], FIRE_MIN_Y - SPRITE_HALF),
    Math.min(meshBox.min[2], -FIRE_Z),
  ]
  const rawMax = [
    Math.max(meshBox.max[0], FIRE_X + SPRITE_HALF),
    Math.max(meshBox.max[1], FIRE_MAX_Y + SPRITE_HALF),
    Math.max(meshBox.max[2], FIRE_Z),
  ]
  const center = [(rawMin[0] + rawMax[0]) / 2, (rawMin[1] + rawMax[1]) / 2, (rawMin[2] + rawMax[2]) / 2]
  content.position.set(-center[0], -center[1], -center[2])

  const bounds = {
    width: rawMax[0] - rawMin[0],
    height: rawMax[1] - rawMin[1],
    depth: rawMax[2] - rawMin[2],
  }
  /** 旧独立舞台 root 在原点时世界坐标 = 原始坐标；root 原点（包围盒中心）在旧世界的位置就是这个 center */
  const legacyPosition = [center[0], center[1], center[2]]

  let faded = false
  const setFade = (fade) => {
    const transparent = fade < 1
    if (faded !== transparent) {
      for (const mat of finishMats) mat.transparent = transparent
      faded = transparent
    }
    for (const mat of finishMats) mat.opacity = fade
    fireMat.opacity = fade
  }

  const update = (time, exitProgress = 0) => {
    const tt = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    for (let i = 0; i < N; i++) {
      const s = seeds[i]
      const f = (tt * .55 + s.t) % 1
      pos[i * 3] = s.x * (1 - f * .35) + Math.sin(tt * 3 + i) * 3 * f
      pos[i * 3 + 1] = -25 + f * (150 + s.s * 22)
      pos[i * 3 + 2] = s.z
    }
    g.attributes.position.needsUpdate = true
    art.rotation.y = tt * 1.05
    setFade(1 - exit)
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

/** 旧「独立 WebGLRenderer + 正交相机」包装：ui-kit 的 flashies-three 仍走这里。 */
export function createFlameBonfire(canvas, gl, width, height, dpr) {
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false); renderer.outputColorSpace = SRGBColorSpace
  const scene = new Scene(); scene.background = null
  const camera = new OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 1, 2000); camera.position.set(0, 0, 1000); camera.lookAt(0, 0, 0)
  scene.add(new AmbientLight(0xffffff, 1.6))
  const key = new DirectionalLight(0xfff0dd, 2.6); key.position.set(-150, 260, 400); scene.add(key)
  const fill = new DirectionalLight(0xbfd8ff, 1.0); fill.position.set(200, 60, 300); scene.add(fill)

  const model = createFlameBonfireModel()
  model.root.position.set(model.legacyPosition[0], model.legacyPosition[1], model.legacyPosition[2])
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
