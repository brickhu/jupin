import { beforeEach, describe, expect, it } from 'vitest'
import { createHudUI } from './ui'
import type { FlashiesView } from './view'

/**
 * HUD 已并入 3D 的同一张可见 WebGL canvas：离屏 2D 画布 → CanvasTexture 全屏 plane → 同一 renderer
 * 的正交 overlay pass。这里用假离屏 2D context 跑真实 createHudUI：
 *   · 不再有可见的第二张 canvas / 第二次 getContext('webgl')；
 *   · 排版 / 命中 / busy / spinner / opacity 仍与 2D 直画版一致（hudState 契约不变）；
 *   · opacity 走材质、spinner 走独立小 plane 旋转 → 都不重传整张纹理。
 */

type Call = [string, ...any[]]

function fakeCtx() {
  const calls: Call[] = []
  const ctx: any = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    textAlign: '',
    textBaseline: '',
    lineCap: '',
    globalAlpha: 1,
    lineWidth: 1,
    calls,
    measureText(text: string) {
      const m = /(\d+(?:\.\d+)?)px/.exec(String(this.font))
      const size = m && m[1] ? parseFloat(m[1]) : 16
      return { width: String(text).length * size * 0.6 }
    },
    clearRect(...a: any[]) { calls.push(['clearRect', ...a]) },
    fillText(text: string, x: number, y: number) { calls.push(['fillText', text, x, y]) },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() { calls.push(['arc']) },
    closePath() {},
    fill() { calls.push(['fill']) },
    stroke() { calls.push(['stroke']) },
    save() {},
    restore() {},
    translate(...a: any[]) { calls.push(['translate', ...a]) },
    rotate(a: number) { calls.push(['rotate', a]) },
    scale(x: number, y: number) { calls.push(['scale', x, y]) },
  }
  return ctx
}

let contexts: any[] = []
let surfaces: any[] = []

beforeEach(() => {
  contexts = []
  surfaces = []
  ;(globalThis as any).wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 812, pixelRatio: 2, safeArea: { bottom: 778 } }),
    createOffscreenCanvas: (opts: any) => {
      const ctx = fakeCtx()
      const s: any = {
        width: opts && opts.width ? opts.width : 1,
        height: opts && opts.height ? opts.height : 1,
        getContext: (t: string) => (t === '2d' ? ctx : null),
      }
      contexts.push(ctx)
      surfaces.push(s)
      return s
    },
  }
})

const VIEW: FlashiesView = {
  cursor: '第 1 步',
  title: '饼干+3',
  desc: '饼干可以补充能量及连战天数',
  scene: 'cookie',
  theme: { bg: '#59D4B5', fg: '#000000' },
  actions: [
    { key: 'skip', label: '跳过' },
    { key: 'next', label: '继续' },
  ],
  tip: '确认信息后继续',
  cursorPlacement: 'left',
}

describe('flashies-three HUD（离屏 2D → CanvasTexture → 同一 WebGLRenderer overlay）', () => {
  it('创建离屏 2D 画布（dpr 放大）→ 全屏 plane + 正交相机 overlay；setView 重画纹理并画 cursor/title/desc/tip/按钮', () => {
    const ui = createHudUI(375, 812, 2)
    expect(surfaces).toHaveLength(1)
    expect(surfaces[0].width).toBe(750)
    expect(surfaces[0].height).toBe(1624)
    const ctx = contexts[0]
    expect(ctx.calls).toContainEqual(['scale', 2, 2])

    const overlay = ui.overlay
    expect(overlay).toBeTruthy()
    expect(overlay.camera.isOrthographicCamera).toBe(true)
    expect(overlay.scene.children).toHaveLength(1)
    const mesh = overlay.scene.children[0]
    expect(mesh.geometry.parameters.width).toBe(375)
    expect(mesh.geometry.parameters.height).toBe(812)
    expect(mesh.material.transparent).toBe(true)
    expect(mesh.material.depthTest).toBe(false)
    expect(mesh.material.depthWrite).toBe(false)
    expect(mesh.material.toneMapped).toBe(false)
    expect(mesh.material.map.isCanvasTexture).toBe(true)
    expect(mesh.material.opacity).toBe(1)

    const v0 = mesh.material.map.version
    ui.setView(VIEW)
    expect(mesh.material.map.version).toBeGreaterThan(v0)
    const texts = ctx.calls.filter((c: Call) => c[0] === 'fillText').map((c: Call) => c[1])
    expect(texts).toContain('第 1 步')
    expect(texts).toContain('饼干+3')
    expect(texts).toContain('饼干可以补充能量及连战天数')
    expect(texts).toContain('确认信息后继续')
    expect(texts).toContain('跳过')
    expect(texts).toContain('继续')

    const st = ui.hudState()
    expect(st.view).toMatchObject({ cursor: '第 1 步', title: '饼干+3', scene: 'cookie', actions: ['skip', 'next'] })
    expect(st.buttons.map((b: any) => b.key)).toEqual(['skip', 'next'])
    expect(st.busy).toBe(false)
    expect(st.loadingKey).toBeNull()
    expect(st.opacity).toBe(1)
    expect(st.spinner).toBe(false)
  })

  it('命中用 layoutActionButtons 同一份坐标；busy → 整颗 disabled / hit null / spinner 独立 plane 旋转（不重传纹理）', () => {
    const ui = createHudUI(375, 812, 2)
    ui.setView(VIEW)
    const mesh = ui.overlay.scene.children[0]
    const b = ui.hudState().buttons[1]!
    const px = 375 / 2 + b.x
    const py = 812 / 2 - b.y
    expect(ui.hitAction(px, py)).toBe('next')
    expect(ui.hit(px, py)).toBe(true)
    expect(ui.hitAction(10, 10)).toBeNull()

    ui.setBusy(true, 'next')
    expect(ui.hitAction(px, py)).toBeNull()
    const busy = ui.hudState()
    expect(busy.busy).toBe(true)
    expect(busy.loadingKey).toBe('next')
    expect(busy.buttons.every((x: any) => x.disabled)).toBe(true)
    expect(busy.buttons.find((x: any) => x.key === 'next')?.loading).toBe(true)
    expect(busy.buttons.find((x: any) => x.key === 'skip')?.loading).toBe(false)
    expect(busy.spinner).toBe(true)

    /** spinner 是 overlay scene 里单独的 plane（renderOrder 1），旋转不重画/上传主纹理 */
    const scene = ui.overlay.scene
    expect(scene.children).toHaveLength(2)
    const spinner = scene.children.find((m: any) => m.renderOrder === 1)
    expect(spinner).toBeTruthy()
    const vBefore = mesh.material.map.version
    ui.tick(123)
    expect(spinner.rotation.z).toBeCloseTo(-((123 % 900) / 900) * Math.PI * 2, 6)
    ui.tick(456)
    expect(spinner.rotation.z).toBeCloseTo(-((456 % 900) / 900) * Math.PI * 2, 6)
    expect(mesh.material.map.version).toBe(vBefore)

    ui.setBusy(false, null)
    expect(ui.hitAction(px, py)).toBe('next')
    expect(ui.hudState().spinner).toBe(false)
    expect(scene.children).toHaveLength(1)

    /** opacity 走材质（含 spinner），不重绘主纹理 */
    ui.setBusy(true, 'next')
    const v2 = mesh.material.map.version
    ui.setOpacity(0.5)
    expect(ui.hudState().opacity).toBe(0.5)
    expect(mesh.material.opacity).toBe(0.5)
    expect(scene.children.find((m: any) => m.renderOrder === 1).material.opacity).toBe(0.5)
    expect(mesh.material.map.version).toBe(v2)
    ui.setBusy(false, null)
    ui.setOpacity(1)
    expect(mesh.material.opacity).toBe(1)
  })

  it('没有 wx.createOffscreenCanvas / 拿不到 2D context → 抛错（index 会按 HUD 初始化失败收口）', () => {
    const saved = (globalThis as any).wx
    try {
      ;(globalThis as any).wx = { getWindowInfo: () => ({ windowHeight: 812, safeArea: { bottom: 778 } }) }
      expect(() => createHudUI(375, 812, 2)).toThrow('createOffscreenCanvas')

      ;(globalThis as any).wx = {
        getWindowInfo: () => ({ windowHeight: 812, safeArea: { bottom: 778 } }),
        createOffscreenCanvas: () => ({ width: 1, height: 1, getContext: () => null }),
      }
      expect(() => createHudUI(375, 812, 2)).toThrow('2D 上下文')
    } finally {
      ;(globalThis as any).wx = saved
    }
  })

  it('dispose 清理 overlay scene / 状态，可重复调用', () => {
    const ui = createHudUI(375, 812, 2)
    ui.setView(VIEW)
    ui.dispose()
    ui.dispose()
    expect(ui.hudState().view).toBeNull()
    expect(ui.hudState().buttons).toEqual([])
    expect(ui.overlay.scene.children).toEqual([])
    expect(ui.hitAction(187, 700)).toBeNull()
  })
})
