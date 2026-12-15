import { beforeAll, describe, expect, it } from 'vitest'
import { createHudUI } from './ui'
import type { FlashiesView } from './view'

/**
 * HUD 已从第二张 WebGL canvas（Three CanvasTexture）改成 **Canvas 2D 直画**（真机只保留 1 个 WebGL 上下文）。
 * 这里用假 2D context 跑真实 createHudUI：排版/命中/loading 状态/透明度/dispose 都得与旧的 hudState 契约一致。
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

beforeAll(() => {
  ;(globalThis as any).wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 812, pixelRatio: 2, safeArea: { bottom: 778 } }),
  }
})

describe('flashies-three HUD（Canvas 2D）', () => {
  it('按 dpr 设画布像素尺寸并 scale；setView 画 cursor/title/desc/tip/按钮', () => {
    const ctx = fakeCtx()
    const canvas = { width: 0, height: 0, getContext: (t: string) => (t === '2d' ? ctx : null) }
    const ui = createHudUI(canvas, 375, 812, 2)
    expect(canvas.width).toBe(750)
    expect(canvas.height).toBe(1624)
    expect(ctx.calls).toContainEqual(['scale', 2, 2])

    ui.setView(VIEW)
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

  it('命中用 layoutActionButtons 的同一份坐标；busy 时整颗 disabled 且 hitAction 为 null、spinner 出现', () => {
    const ctx = fakeCtx()
    const canvas = { width: 0, height: 0, getContext: () => ctx }
    const ui = createHudUI(canvas, 375, 812, 2)
    ui.setView(VIEW)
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
    const arcCalls = ctx.calls.filter((c: Call) => c[0] === 'arc').length
    ui.tick(123)
    expect(ctx.calls.filter((c: Call) => c[0] === 'arc').length).toBeGreaterThan(arcCalls)

    // 解锁（translate / hide 之后由 index.ts 调）
    ui.setBusy(false, null)
    expect(ui.hitAction(px, py)).toBe('next')
    expect(ui.hudState().spinner).toBe(false)

    // 透明度：setOpacity(0) 时不再绘制文字/按钮（只 clear）
    ui.setOpacity(0)
    expect(ui.hudState().opacity).toBe(0)
    const before = ctx.calls.filter((c: Call) => c[0] === 'fillText').length
    ui.setOpacity(0)
    expect(ctx.calls.filter((c: Call) => c[0] === 'fillText').length).toBe(before)
    ui.setOpacity(1)
    expect(ui.hudState().opacity).toBe(1)
  })

  it('dispose 清掉当前 view / 按钮并可重复调用', () => {
    const ctx = fakeCtx()
    const canvas = { width: 0, height: 0, getContext: () => ctx }
    const ui = createHudUI(canvas, 375, 812, 2)
    ui.setView(VIEW)
    ui.dispose()
    ui.dispose()
    expect(ui.hudState().view).toBeNull()
    expect(ui.hudState().buttons).toEqual([])
    expect(ui.hitAction(187, 700)).toBeNull()
  })
})
