import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * 真实组件状态的迷你运行时测试（假 Component / setData / triggerEvent）：
 * ⚠️ 单击必须由 touchend 无位移抬手直接触发，不能依赖小程序在 catchtouch 行上可能不补发的 tap。
 */
interface DialogConfig {
  data: Record<string, unknown>
  properties: Record<string, { value?: unknown }>
  methods: Record<string, (...args: any[]) => unknown>
}

let config: DialogConfig

beforeAll(async () => {
  vi.useFakeTimers()
  const g = globalThis as unknown as { Component?: (c: DialogConfig) => void }
  const old = g.Component
  g.Component = (c: DialogConfig) => {
    config = c
  }
  await import('./half-screen-dialog')
  if (old === undefined) delete g.Component
  else g.Component = old
})

afterAll(() => {
  vi.useRealTimers()
})

interface DialogInstance {
  data: Record<string, any>
  events: Array<{ name: string; detail: unknown }>
  setData: (patch: Record<string, unknown>) => void
  triggerEvent: (name: string, detail?: unknown) => void
  onDragStart: (e: unknown) => void
  onDragMove: (e: unknown) => void
  onDragEnd: () => void
  onDragCancel: () => void
  onGrabberTap: () => void
  syncWindowStyle: () => void
  toggle: (open: boolean) => void
  [name: string]: any
}

function touch(clientY: number): unknown {
  return { touches: [{ clientY }] }
}

function mount(overrides: Record<string, unknown>): DialogInstance {
  const inst = {} as unknown as DialogInstance
  inst.data = { ...config.data }
  inst.events = []
  inst.setData = (patch) => {
    Object.assign(inst.data, patch)
  }
  inst.triggerEvent = (name, detail) => {
    inst.events.push({ name, detail })
  }

  for (const [name, def] of Object.entries(config.properties)) inst.data[name] = def.value
  Object.assign(inst.data, overrides)
  inst.data.windowMetrics = { statusBarHeight: 44, screenHeight: 812 }

  for (const [name, fn] of Object.entries(config.methods)) inst[name] = fn.bind(inst)
  inst.syncWindowStyle()
  return inst
}

describe('half-screen-dialog 的 grabber 单击运行时', () => {
  it('一步打开的 large：touchend 无位移抬手直接 requestClose(grabber)', () => {
    const inst = mount({ mode: 'large', grabber: true, show: true })
    inst.onDragStart(touch(120))
    inst.onDragEnd()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'grabber' } })
  })

  it('large + height 的半屏 step（未展开）：同样单击直接隐藏', () => {
    const inst = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    inst.onDragStart(touch(120))
    inst.onDragEnd()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'grabber' } })
  })

  it('默认 titlebar 关闭钮的 bindtap 仍会请求关闭（不再被 catchtouchstart 截断）', () => {
    const inst = mount({ mode: 'fit-content', show: true })
    inst.onCloseTap()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'button' } })
  })

  it('从半屏 step 展开的全屏：单击只收回 expanded，不关闭，再点才关', () => {
    const inst = mount({ mode: 'large', height: '44vh', grabber: true, expanded: true, show: true })
    expect(inst.data.expanded).toBe(true)
    inst.onDragStart(touch(120))
    inst.onDragEnd()
    expect(inst.events).toHaveLength(0)
    expect(inst.data.expanded).toBe(false)
    expect(inst.data.windowStyle).toContain('height:44vh;')
    expect(inst.data.show).toBe(true)

    inst.onDragStart(touch(120))
    inst.onDragEnd()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'grabber' } })
  })

  it('移动超过 4px 不算单击；touchcancel 不算单击', () => {
    const moved = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    moved.onDragStart(touch(200))
    moved.onDragMove(touch(190))
    moved.onDragEnd()
    expect(moved.events).toHaveLength(0)
    expect(moved.data.show).toBe(true)

    const canceled = mount({ mode: 'large', grabber: true, show: true })
    canceled.onDragStart(touch(200))
    canceled.onDragCancel()
    expect(canceled.events).toHaveLength(0)
    expect(canceled.data.show).toBe(true)
  })

  it('整个面板非点击区可拖：空白区下拉超过阈值会关闭，空白点一下不误关', () => {
    const inst = mount({ mode: 'large', grabber: true, show: true })
    inst.onPanelDragStart(touch(200))
    inst.onDragEnd()
    expect(inst.data.show).toBe(true)
    expect(inst.events).toHaveLength(0)

    inst.onPanelDragStart(touch(200))
    inst.onDragMove(touch(260))
    inst.onDragEnd()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'drag' } })
  })

  it('scroll-view 不在边界时仍滚内容；到顶下拉 / 到底上滑才把手势交给面板', () => {
    const mid = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    mid.scrollTop = 100
    mid.scrollHeight = 500
    mid.scrollViewHeight = 200
    mid.onContentTouchStart(touch(200))
    mid.onContentTouchMove(touch(140))
    expect(mid.dragActive).toBe(false)
    mid.onContentTouchEnd()
    expect(mid.data.expanded).toBe(false)

    const bottom = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    bottom.scrollTop = 300
    bottom.scrollHeight = 500
    bottom.scrollViewHeight = 200
    bottom.onContentTouchStart(touch(200))
    bottom.onContentTouchMove(touch(140))
    expect(bottom.data.panelStyle).toContain('calc(44vh + 60px)')
    bottom.onContentTouchEnd()
    expect(bottom.data.expanded).toBe(true)

    const top = mount({ mode: 'large', grabber: true, show: true })
    top.scrollTop = 0
    top.scrollHeight = 500
    top.scrollViewHeight = 200
    top.onContentTouchStart(touch(200))
    top.onContentTouchMove(touch(260))
    top.onContentTouchEnd()
    expect(top.data.show).toBe(false)
    expect(top.events).toContainEqual({ name: 'close', detail: { source: 'drag' } })
  })

  it('grabber + fit-content：max-height 85vh，上滑不展开，单击抓手仍可关闭', () => {
    const inst = mount({ mode: 'fit-content', grabber: true, show: true })
    expect(inst.data.windowMode).toBe('fit-content')
    expect(inst.data.windowStyle).toContain('max-height:85vh;')
    inst.onDragStart(touch(200))
    inst.onDragMove(touch(140))
    inst.onDragEnd()
    expect(inst.data.expanded).toBe(false)
    expect(inst.events).toHaveLength(0)
    expect(inst.data.show).toBe(true)

    inst.onDragStart(touch(200))
    inst.onDragEnd()
    expect(inst.data.show).toBe(false)
    expect(inst.events).toContainEqual({ name: 'close', detail: { source: 'grabber' } })
  })

  it('抓手条拖动改透明度：下滑 20%→40%，上滑 20%→0%（不改高度 / 圆角）', () => {
    const down = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    down.onDragStart(touch(200))
    down.onDragMove(touch(228))
    expect(down.data.grabBarStyle).toBe('opacity:var(--opacity-30);')
    down.onDragMove(touch(300))
    expect(down.data.grabBarStyle).toBe('opacity:var(--opacity-40);')

    const up = mount({ mode: 'large', height: '44vh', grabber: true, show: true })
    up.onDragStart(touch(200))
    up.onDragMove(touch(172))
    expect(up.data.grabBarStyle).toBe('opacity:var(--opacity-10);')
    up.onDragMove(touch(144))
    expect(up.data.grabBarStyle).toBe('opacity:0;')
  })

  it('grabberFull 只在 large 无 height 或 large+height 已 expanded 时为 true', () => {
    expect(mount({ mode: 'large', grabber: true, show: true }).data.grabberFull).toBe(true)
    expect(mount({ mode: 'large', height: '44vh', grabber: true, show: true }).data.grabberFull).toBe(false)
    expect(
      mount({ mode: 'large', height: '44vh', grabber: true, expanded: true, show: true }).data.grabberFull,
    ).toBe(true)
    expect(mount({ mode: 'fit-content', grabber: true, show: true }).data.grabberFull).toBe(false)
  })

  it('全屏态向下拖动后回弹：保持灰色条态（20%），落定后也不切回收起按钮；向上拖才切回', () => {
    const inst = mount({ mode: 'large', grabber: true, show: true })
    expect(inst.data.grabberFull).toBe(true)
    expect(inst.data.grabberShowBar).toBe(false)
    inst.onDragStart(touch(200))
    inst.onDragMove(touch(228))
    expect(inst.data.grabberShowBar).toBe(true)
    expect(inst.data.grabBarStyle).toBe('opacity:var(--opacity-30);')
    inst.onDragEnd()
    expect(inst.data.grabberShowBar).toBe(true)
    expect(inst.data.grabBarStyle).toBe('opacity:var(--opacity-20);')
    expect(inst.data.show).toBe(true)
    vi.advanceTimersByTime(220)
    expect(inst.data.grabberShowBar).toBe(true)
    expect(inst.data.grabBarStyle).toBe('opacity:var(--opacity-20);')
    expect(inst.data.show).toBe(true)

    inst.onDragStart(touch(200))
    inst.onDragMove(touch(172))
    expect(inst.data.grabberShowBar).toBe(false)
  })
})
