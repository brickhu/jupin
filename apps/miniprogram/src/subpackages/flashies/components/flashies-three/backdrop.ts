// @ts-nocheck
/**
 * flashies-three 的全屏**背景层**：主题底色 + bglight 径向浅色光 —— 画进**同一个 WebGL canvas**，
 * screen-space 全屏 quad，先于 3D 场景（见 shared-stage.f3RenderLayers）。
 *
 * ⚠️ 真机黑底坑（a8275ff5 真机反馈「图标文字正常，背景全黑」）：
 *   `canvas.getContext('webgl')` 不传 alpha ⇒ 画布是不透明黑底。此时 WebGLRenderer 的 alpha:true 无效
 *   （context 已创建），Three 的 WebGLBackground 还会把 clearAlpha 强制成 1 ⇒ 外层 view 的 `background`
 *   和 `<image>` bglight 根本透不出来 ⇒ 真机只有黑底。
 *   ⇒ ① index._mountScene 里 `getContext('webgl', { alpha: true, premultipliedAlpha: true })`（官方 tip：
 *        支持透明 WebGL 画布）；
 *     ② 背景不再依赖外层透出：本模块用 WebGL 自己画底色 + bglight（screen-space pass）；
 *     ③ 若某个机型仍拿不到 alpha 画布（getContextAttributes().alpha === false），index 走降级：
 *        backdrop 以不透明 alpha=1 绘制，enter/leave 的底色淡入淡出改由外层 view 的 CSS opacity 承担。
 *
 * 底色 / bglight 的透明度口径（与旧 CSS 两层完全一致）：
 *   · 底色层：rgba(bg, alpha)；
 *   · bglight 层：flashies-bglight.png（256×512，**纯白** + alpha 渐变，max a≈117/255），scaleToFill 铺满，
 *     以 lightOpacity（= 当前底色 alpha）叠在底色之上；
 *   · 预乘输出：rgb = white*la + bg*alpha*(1-la)，a = la + alpha*(1-la)（la = light.a * lightOpacity）。
 *   · hold：alpha=1 → 不透明主题底色 + 光层；enter 0→1；leave 1→0；transit 用两屏底色的中间色（alpha=1）。
 *
 * 底色/alpha/light 由 index.setBgCss() → stage.setBackdrop(rgb, alpha, light) 每拍更新（uniform，不重传纹理）。
 * 输出是**预乘 alpha**（材质 transparent:false ⇒ NoBlending，直接写 framebuffer）；不依赖 clear 颜色状态。
 */
import { CanvasTexture, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3 } from './three-bundle'

/** bglight 资源（仍在分包里；WXML 不再有 <image>，由本模块用离屏 2D canvas 加载后当 alpha 贴图） */
const LIGHT_SRC = '/subpackages/flashies/components/flashies-three/flashies-bglight.png'
const LIGHT_W = 256
const LIGHT_H = 512

const VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = `
uniform vec3 uBg;
uniform float uAlpha;
uniform sampler2D uLight;
uniform float uLightOpacity;
uniform float uHasLight;
varying vec2 vUv;
void main() {
  // bglight 是纯白光层（RGB 全 255），只取 alpha 当径向光强；未加载完 / 加载失败 = 没有光层。
  float la = 0.0;
  if (uHasLight > 0.5) la = texture2D(uLight, vUv).a * uLightOpacity;
  // 预乘输出：白*la 叠在 (bg*alpha) 上，等价于旧 CSS 里「bg 色层 → bglight 图片层」的合成。
  vec3 rgb = vec3(la) + uBg * uAlpha * (1.0 - la);
  float a = la + uAlpha * (1.0 - la);
  gl_FragColor = vec4(rgb, a);
}
`

/**
 * 创建背景层（不创建可见 canvas；只建全屏 quad + 一个异步加载的 bglight alpha 贴图）。
 * @returns { scene, camera, set(rgb, alpha, light), debug(), dispose() }
 */
export function createFlashiesBackdrop(w, h) {
  const cssW = Number(w) > 0 ? Number(w) : 375
  const cssH = Number(h) > 0 ? Number(h) : 667

  const uniforms = {
    uBg: { value: new Vector3(0, 0, 0) },
    uAlpha: { value: 0 },
    uLight: { value: null },
    uLightOpacity: { value: 0 },
    uHasLight: { value: 0 },
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: false, // ⇒ 渲染器用 NoBlending：直接写预乘 RGBA
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1000
  const scene = new Scene()
  scene.add(mesh)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  // 无头兼容的默认状态：alpha 0（透明）—— index 一定会 set()；没 set 也不会盖成黑底
  let state = { rgb: [0, 0, 0], alpha: 0, light: 0 }
  let lightTex = null
  let lightLoaded = false
  let disposed = false

  function set(rgb, alpha, light) {
    const r = Array.isArray(rgb) ? Number(rgb[0]) || 0 : 0
    const g = Array.isArray(rgb) ? Number(rgb[1]) || 0 : 0
    const b = Array.isArray(rgb) ? Number(rgb[2]) || 0 : 0
    const a = Number.isFinite(Number(alpha)) ? Math.min(1, Math.max(0, Number(alpha))) : 0
    const l = Number.isFinite(Number(light)) ? Math.min(1, Math.max(0, Number(light))) : 0
    state = { rgb: [r, g, b], alpha: a, light: l }
    if (disposed) return
    uniforms.uBg.value.set(r / 255, g / 255, b / 255)
    uniforms.uAlpha.value = a
    uniforms.uLightOpacity.value = l
  }

  /** 异步加载 bglight：离屏 2D 画布绘制（= 旧的 <image mode="scaleToFill">）→ CanvasTexture（只当 alpha 用） */
  function loadLight() {
    try {
      if (typeof wx === 'undefined' || typeof wx.createOffscreenCanvas !== 'function') return
      const off = wx.createOffscreenCanvas({ type: '2d', width: LIGHT_W, height: LIGHT_H })
      if (!off || typeof off.createImage !== 'function') return
      const img = off.createImage()
      if (!img) return
      img.onload = () => {
        if (disposed) return
        try {
          const ctx = off.getContext('2d')
          if (!ctx) return
          ctx.clearRect(0, 0, LIGHT_W, LIGHT_H)
          ctx.drawImage(img, 0, 0, LIGHT_W, LIGHT_H)
          const tex = new CanvasTexture(off)
          lightTex = tex
          lightLoaded = true
          uniforms.uLight.value = tex
          uniforms.uHasLight.value = 1
        } catch (e) { /* 光层加载失败 → 仅主题底色（不黑屏） */ }
      }
      img.onerror = () => { /* 同上：仅底色 */ }
      img.src = LIGHT_SRC
    } catch (e) { /* 同上：仅底色 */ }
  }
  loadLight()

  function debug() {
    return {
      rgb: state.rgb.slice(),
      alpha: state.alpha,
      light: state.light,
      hasLight: uniforms.uHasLight.value === 1,
      lightLoaded,
      uniforms: {
        uBg: [uniforms.uBg.value.x, uniforms.uBg.value.y, uniforms.uBg.value.z],
        uAlpha: uniforms.uAlpha.value,
        uLightOpacity: uniforms.uLightOpacity.value,
        uHasLight: uniforms.uHasLight.value,
      },
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    try { scene.remove(mesh) } catch (e) { /* ignore */ }
    try { mesh.geometry?.dispose?.() } catch (e) { /* ignore */ }
    try { material.dispose() } catch (e) { /* ignore */ }
    try { lightTex?.dispose?.() } catch (e) { /* ignore */ }
    lightTex = null
    lightLoaded = false
  }

  return { scene, camera, set, debug, dispose }
}
