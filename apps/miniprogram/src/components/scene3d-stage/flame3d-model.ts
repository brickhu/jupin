// @ts-nocheck -- vendored three.js build is JS-only; this module is the flame sibling of cookie3d-model.ts.
/**
 * ⭐ 连战「火焰」· WebGL 3D 火焰（flow-modal 的 `flame` step）。
 *
 * 复用 canvas 版 fire.svg 的外焰 / 内焰 / 高光三层轮廓，但用 WebGL 实时渲染：
 *   · 外焰、内焰各自按 y 做「上摆下稳」的流体摆动（CPU 更新顶点，WebGL 画）；
 *   · 三层暖色渐变 + 中心暖光晕 + 上升火星，入场从内芯先亮、外焰再展开；
 *   · 画面高度严格等于 canvas 的 65%（外焰 bbox；不以光晕 / 火星计）。
 * 背景的整屏火光闪烁由 flow-modal 的 .flame-ambient 两层叠加（见 app.wxss）。
 * 时钟契约与 trophy / cookie 完全一致：renderAt(t, exitProgress)，退场用 camera.zoom 缩到中心。
 */
import * as THREE from '../../lib/vendor/three-bundle'
import { HIGHLIGHT_D, INNER_D, OUTER_D, parsePath, type FlameSubPath } from '../canvas-stage/flame-draw'
import { clamp01, smoothstep } from '../canvas-stage/math'

export interface Flame3DScene {
  renderAt(t: number, exitProgress?: number): void
  dispose(): void
}

/** 外焰（主题图案）的总高度 = canvas 高度的 65% */
export const FLAME3D_HEIGHT_RATIO = 0.65

const OUTER = parsePath(OUTER_D)
const INNER = parsePath(INNER_D)
const HIGHLIGHT = parsePath(HIGHLIGHT_D)

/** SVG 坐标的边界：x 中心 / y 中心 / 高。把外焰 bbox 摆到画布正中。 */
const BOUNDS = (() => {
  const pts = OUTER[0].pts
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, height: maxY - minY, maxY }
})()

/** 火根（缩放支点）在 24×24 坐标里的位置：贴着外焰底边 */
const BASE_Y = BOUNDS.maxY
const BASE_X = BOUNDS.cx

/** 水平方向的摆动：根不动，越到火尖摆得越开（不摆 y，外焰高度才能一直锁在 65%） */
function wobbleX(x: number, y: number, t: number, amp: number, freq: number, phase: number): number {
  const r = clamp01((BASE_Y - y) / (BASE_Y - 1.5))
  const shaped = r * r * r
  const wave = Math.sin(2 * Math.PI * (freq * t - y * 0.06) + phase)
    + 0.22 * Math.sin(2 * Math.PI * (freq * 1.9 * t + x * 0.4) + phase * 1.7)
  return shaped * amp * wave
}

type LayerSpec = {
  subs: FlameSubPath[]
  low: number
  high: number
  alpha: number
  amp: number
  freq: number
  phase: number
  smallAmp: number
}

function hexlerp(low: number, high: number, f: number): THREE.Color {
  return new THREE.Color(low).lerp(new THREE.Color(high), f)
}

export function createFlame3DScene(canvas: any, gl: any, width: number, height: number, dpr: number): Flame3DScene {
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(dpr)
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 20)
  camera.position.set(0, 0, 3)

  /** 世界像素 / SVG 单位：外焰 bbox 纵向正好占 canvas 的 65% */
  const S = (height * FLAME3D_HEIGHT_RATIO) / BOUNDS.height

  type BuiltLayer = {
    specs: LayerSpec
    meshes: THREE.Mesh[]
    geos: THREE.BufferGeometry[]
    bases: Float32Array[]
  }
  const layers: BuiltLayer[] = []
  const disposeList: Array<{ dispose(): void }> = []

  function buildLayer(spec: LayerSpec): BuiltLayer {
    const maxArea = Math.max(...spec.subs.map((s) => s.area), 1)
    const meshes: THREE.Mesh[] = []
    const geos: THREE.BufferGeometry[] = []
    const bases: Float32Array[] = []
    for (const sub of spec.subs) {
      const pts = sub.pts
      const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2((x - BOUNDS.cx) * S, (BOUNDS.cy - y) * S)))
      const geo = new THREE.ShapeGeometry(shape)
      const pos = geo.attributes.position
      const base = new Float32Array(pos.array as Float32Array)
      /** 每顶点建立渐变：下部深暖橙，顶部亮黄；小火星也沿用所在层色 */
      const colors = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        const y = (pos.getY(i) as number) / S + BOUNDS.cy
        const f = clamp01((BOUNDS.maxY - y) / BOUNDS.height)
        const c = hexlerp(spec.low, spec.high, f)
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, opacity: spec.alpha,
        depthTest: false, depthWrite: false, toneMapped: false,
      })
      disposeList.push(geo, mat)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      mesh.renderOrder = sub.area < maxArea * 0.08 ? 4 : 2
      scene.add(mesh)
      meshes.push(mesh); geos.push(geo); bases.push(base)
    }
    const built: BuiltLayer = { specs: spec, meshes, geos, bases }
    layers.push(built)
    return built
  }

  const outer = buildLayer({ subs: OUTER, low: 0xff6a14, high: 0xffa525, alpha: 0.97, amp: 0.45, freq: 1.15, phase: 0, smallAmp: 0.1 })
  const inner = buildLayer({ subs: INNER, low: 0xffab2e, high: 0xffd45d, alpha: 0.98, amp: 0.30, freq: 1.75, phase: 1.2, smallAmp: 0.16 })
  const highlight = buildLayer({ subs: HIGHLIGHT, low: 0xffe391, high: 0xffefba, alpha: 0.72, amp: 0.16, freq: 1.9, phase: 2.1, smallAmp: 0.05 })

  /**
   * 让顶点跟着时间摆动：从 base（未变形）读位置 → wobble → 绕火根按入场比例缩放。
   * 所有顶点都由 JS 更新后交给 WebGL 画；没有 2D canvas。
   */
  function deform(built: BuiltLayer, t: number, scale: number, scaleX = 1, alpha = 1): void {
    const maxArea = Math.max(...built.specs.subs.map((s) => s.area), 1)
    for (let g = 0; g < built.geos.length; g++) {
      const sub = built.specs.subs[g]
      const geo = built.geos[g]
      const pos = geo.attributes.position
      const base = built.bases[g]
      const amp = sub.area < maxArea * 0.08 ? built.specs.smallAmp : built.specs.amp
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3] / S + BOUNDS.cx
        const by = BOUNDS.cy - base[i * 3 + 1] / S
        const wx = bx + wobbleX(bx, by, t, amp, built.specs.freq, built.specs.phase)
        const sx = BASE_X + (wx - BASE_X) * scale * scaleX
        const sy = BASE_Y + (by - BASE_Y) * scale
        pos.setXY(i, (sx - BOUNDS.cx) * S, (BOUNDS.cy - sy) * S)
      }
      pos.needsUpdate = true
    }
    for (const mesh of built.meshes) (mesh.material as THREE.MeshBasicMaterial).opacity = built.specs.alpha * alpha
  }

  /** 背景暖光：一块加色混合的径向光晕，亮度按多个不同频率轻微闪动（火光） */
  const haloMat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uGain: { value: 0 }, uSize: { value: 1.08 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform float uGain; uniform float uSize;
      void main(){
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float flick = 0.78 + 0.13 * sin(6.2831853 * 0.83 * uTime) + 0.07 * sin(6.2831853 * 2.17 * uTime + 1.3) + 0.04 * sin(6.2831853 * 4.9 * uTime);
        float g = smoothstep(uSize, 0.05, d);
        float a = g * uGain * (0.22 + 0.13 * flick);
        gl_FragColor = vec4(1.0, 0.63, 0.25, a);
      }`,
  })
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.15, height * 1.15), haloMat)
  halo.position.z = -2
  halo.renderOrder = -10
  halo.frustumCulled = false
  disposeList.push(haloMat, halo.geometry)
  scene.add(halo)

  /** 上升火星：18 颗确定性循环粒子（无状态池，和旧 2D 版同一套轨迹公式） */
  const emberGeo = new THREE.CircleGeometry(1, 8)
  disposeList.push(emberGeo)
  const embers: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; i: number }> = []
  for (let i = 0; i < 18; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xffe8c2 : 0xffd08a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending })
    const mesh = new THREE.Mesh(emberGeo, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 5
    scene.add(mesh)
    embers.push({ mesh, mat, i })
  }

  function renderAt(time: number, exitProgress = 0): void {
    const t = Number.isFinite(time) ? Math.max(0, time) : 0
    const exit = clamp01(Number.isFinite(exitProgress) ? exitProgress : 0)
    if (exit >= 1) { renderer.clear(); return }
    camera.zoom = 1 - exit
    camera.updateProjectionMatrix()

    /** 内芯先亮，外焰 300ms 后展开到 1060ms 完全落定；单调不超调，所以外焰 bbox 从不超过 65% */
    const innerScale = t <= 0 ? 0 : smoothstep(0, 0.32, t)
    const outerScale = t <= 0.3 ? 0 : smoothstep(0.3, 1.06, t)
    const settled = t >= 1.06
    const flickX = 1 + 0.028 * Math.sin(2 * Math.PI * 0.9 * t) + 0.016 * Math.sin(2 * Math.PI * 2.3 * t + 1)

    if (outerScale > 0) {
      /** cap x 的幅度：这里只做横向抖动，不动高度 */
      deform(outer, t, outerScale, outerScale * flickX, smoothstep(0.3, 0.44, t))
    } else {
      for (const mesh of outer.meshes) mesh.visible = false
    }
    if (outerScale > 0) for (const mesh of outer.meshes) mesh.visible = true
    if (innerScale > 0) deform(inner, t, innerScale, innerScale * (1 + 0.035 * Math.sin(2 * Math.PI * 1.3 * t + 2)), 1)
    else for (const mesh of inner.meshes) mesh.visible = false
    if (innerScale > 0) for (const mesh of inner.meshes) mesh.visible = true
    if (innerScale > 0.6) {
      deform(highlight, t, innerScale, innerScale, 0.62 + 0.16 * Math.sin(2 * Math.PI * 1.7 * t))
      for (const mesh of highlight.meshes) mesh.visible = true
    } else for (const mesh of highlight.meshes) mesh.visible = false

    haloMat.uniforms.uTime.value = t
    haloMat.uniforms.uGain.value = smoothstep(0, 0.45, t) * (settled ? 1 : 0.6)

    for (const { mesh, mat, i } of embers) {
      if (t < 0.36) { mesh.visible = false; continue }
      const life = 1.5 + (i % 5) * 0.18
      const p = ((t - 0.36) / life + i * 0.137) % 1
      const x = 7.5 + (i * 0.61) % 9 + Math.sin(2 * Math.PI * (p * 1.6 + i * 0.7)) * 0.7
      const y = 22 - 17 * p
      mesh.visible = true
      mesh.position.set((x - BOUNDS.cx) * S, (BOUNDS.cy - y) * S, 1)
      mesh.scale.setScalar((0.16 + (i % 4) * 0.035) * (1 - p * 0.5) * S)
      mat.opacity = clamp01(p * 5) * (1 - p) * 0.8
    }

    renderer.render(scene, camera)
  }

  return {
    renderAt,
    dispose() {
      for (const d of disposeList) {
        try { d.dispose() } catch (e) { /* best-effort */ }
      }
      try { renderer.forceContextLoss?.() } catch (e) { /* best-effort */ }
    },
  }
}
