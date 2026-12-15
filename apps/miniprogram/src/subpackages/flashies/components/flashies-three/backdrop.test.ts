import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFlashiesBackdrop } from './backdrop'

/**
 * WebGL 背景层（单 canvas 内、先于 3D）：主题底色 uniform + bglight alpha 贴图（离屏 2D 加载）。
 * 真机 getContext('webgl') 默认不透明黑底，外层 view/bglight 透不出来 → 背景必须由这里自己画。
 */

type Any = any
let offs: Any[] = []
let drawCalls: Any[] = []
let origWx: Any

function fakeCtx() {
  return {
    clearRect() {},
    drawImage(...args: Any[]) { drawCalls.push(args) },
  }
}

beforeEach(() => {
  offs = []
  drawCalls = []
  origWx = (globalThis as Any).wx
  ;(globalThis as Any).wx = {
    createOffscreenCanvas: (opts: Any) => {
      const ctx = fakeCtx()
      const off: Any = {
        width: opts.width,
        height: opts.height,
        getContext: (t: string) => (t === '2d' ? ctx : null),
        createImage: () => {
          const img: Any = { width: 256, height: 512, onload: null, onerror: null }
          Object.defineProperty(img, 'src', {
            set(v: string) {
              img.__src = v
              setTimeout(() => { if (typeof img.onload === 'function') img.onload() }, 0)
            },
            get() { return img.__src },
          })
          return img
        },
      }
      offs.push(off)
      return off
    },
  }
})

afterEach(() => {
  ;(globalThis as Any).wx = origWx
})

describe('flashies-three WebGL 背景层（backdrop）', () => {
  it('全屏 quad 用 ShaderMaterial：transparent=false（NoBlending 写预乘 RGBA）、depth off、toneMapped=false；默认透明 alpha 0', () => {
    const bd = createFlashiesBackdrop(375, 812)
    const mesh = bd.scene.children[0]
    expect(mesh.geometry.parameters.width).toBe(2)
    expect(mesh.geometry.parameters.height).toBe(2)
    expect(mesh.material.isShaderMaterial).toBe(true)
    expect(mesh.material.transparent).toBe(false)
    expect(mesh.material.depthTest).toBe(false)
    expect(mesh.material.depthWrite).toBe(false)
    expect(mesh.material.toneMapped).toBe(false)
    expect(bd.camera.isOrthographicCamera).toBe(true)
    // 默认：不透明黑底不会出现（uAlpha 0 = 透明），没 set 也不会盖黑
    expect(bd.debug()).toMatchObject({ rgb: [0, 0, 0], alpha: 0, light: 0, hasLight: false })
    bd.dispose()
  })

  it('set(rgb, alpha, light) 只更新 uniform（底色 0..255 → 0..1、alpha/light 0..1），不重绘纹理', () => {
    const bd = createFlashiesBackdrop(375, 812)
    bd.set([89, 212, 181], 0.5, 0.25)
    const d = bd.debug()
    expect(d.rgb).toEqual([89, 212, 181])
    expect(d.uniforms.uBg[0]).toBeCloseTo(89 / 255, 6)
    expect(d.uniforms.uBg[1]).toBeCloseTo(212 / 255, 6)
    expect(d.uniforms.uBg[2]).toBeCloseTo(181 / 255, 6)
    expect(d.uniforms.uAlpha).toBe(0.5)
    expect(d.uniforms.uLightOpacity).toBe(0.25)
    // 夹紧 0..1
    bd.set([138, 56, 245], 5, -1)
    expect(bd.debug()).toMatchObject({ rgb: [138, 56, 245], alpha: 1, light: 0 })
    bd.dispose()
  })

  it('bglight：离屏 2D 加载 flashies-bglight.png → drawImage 256×512 → CanvasTexture 设为 uLight（uHasLight=1）', async () => {
    const bd = createFlashiesBackdrop(375, 812)
    expect(offs).toHaveLength(1)
    expect(offs[0].width).toBe(256)
    expect(offs[0].height).toBe(512)
    await new Promise((r) => setTimeout(r, 20))
    const d = bd.debug()
    expect(d.hasLight).toBe(true)
    expect(d.lightLoaded).toBe(true)
    expect(d.uniforms.uHasLight).toBe(1)
    expect(d.uniforms.uLightOpacity).toBe(0)
    expect(drawCalls.length).toBeGreaterThan(0)
    expect(drawCalls[0].slice(1)).toEqual([0, 0, 256, 512])
    // 透明 WebGL 画布没拿到时（降级）也只靠 set 的 alpha 控制，不依赖这里
    bd.dispose()
  })

  it('没有 wx.createOffscreenCanvas / 加载失败 → 不抛错：hasLight 保持 false（只剩主题底色，不黑屏）', async () => {
    ;(globalThis as Any).wx = {}
    const bd = createFlashiesBackdrop(375, 812)
    expect(bd.debug().hasLight).toBe(false)
    bd.set([65, 119, 201], 1, 1)
    expect(bd.debug()).toMatchObject({ rgb: [65, 119, 201], alpha: 1, light: 1, hasLight: false })
    bd.dispose()
    bd.dispose()
  })
})
