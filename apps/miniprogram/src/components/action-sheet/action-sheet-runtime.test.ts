import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * 真实组件状态运行时：假 Component / setData / 事件表 + 假时钟。
 * 覆盖点击菜单 / 取消 / 遮罩、禁用项、重复点击、定时器清理。
 */
interface SheetConfig {
  data: Record<string, unknown>
  properties: Record<string, { value?: unknown }>
  lifetimes: Record<string, (this: SheetInstance) => void>
  methods: Record<string, (this: SheetInstance, ...args: any[]) => unknown>
}

interface SheetInstance {
  data: Record<string, any>
  events: Array<{ name: string; detail: unknown }>
  setData: (patch: Record<string, unknown>) => void
  triggerEvent: (name: string, detail?: unknown) => void
  syncMenus: (raw: unknown) => void
  toggle: (open: boolean) => void
  dismiss: () => boolean
  onMaskTap: () => void
  onCancelTap: () => void
  onItemTap: (e: unknown) => void
  attached: () => void
  detached: () => void
  [name: string]: any
}

let config: SheetConfig

beforeAll(async () => {
  vi.useFakeTimers()
  const g = globalThis as unknown as { Component?: (c: SheetConfig) => void }
  const old = g.Component
  g.Component = (c: SheetConfig) => {
    config = c
  }
  await import('./action-sheet')
  if (old === undefined) delete g.Component
  else g.Component = old
})

afterAll(() => {
  vi.useRealTimers()
})

function mount(overrides: Record<string, unknown> = {}): SheetInstance {
  const inst = {} as unknown as SheetInstance
  inst.data = { ...config.data, rows: [] }
  inst.events = []
  inst.setData = (patch) => {
    Object.assign(inst.data, patch)
  }
  inst.triggerEvent = (name, detail) => {
    inst.events.push({ name, detail })
  }
  for (const [name, def] of Object.entries(config.properties)) inst.data[name] = def.value
  Object.assign(inst.data, overrides)
  for (const [name, fn] of Object.entries(config.methods)) inst[name] = fn.bind(inst)
  inst.attached = config.lifetimes.attached!.bind(inst)
  inst.detached = config.lifetimes.detached!.bind(inst)
  return inst
}

function tap(index: unknown): unknown {
  return { currentTarget: { dataset: { index } } }
}

describe('action-sheet 的显示 / 收起动画', () => {
  it('打开先挂载、20ms 后才 entered；收起先翻 entered、220ms 后摘 mounted', () => {
    const inst = mount({ show: true })
    inst.toggle(true)
    expect(inst.data.mounted).toBe(true)
    expect(inst.data.entered).toBe(false)
    vi.advanceTimersByTime(19)
    expect(inst.data.entered).toBe(false)
    vi.advanceTimersByTime(1)
    expect(inst.data.entered).toBe(true)

    inst.toggle(false)
    expect(inst.data.entered).toBe(false)
    expect(inst.data.mounted).toBe(true)
    vi.advanceTimersByTime(219)
    expect(inst.data.mounted).toBe(true)
    vi.advanceTimersByTime(1)
    expect(inst.data.mounted).toBe(false)
  })

  it('收起途中再打开会取消旧 closeTimer，不会被上一轮摘掉', () => {
    const inst = mount({ show: true })
    inst.toggle(true)
    vi.advanceTimersByTime(20)
    inst.toggle(false)
    vi.advanceTimersByTime(100)
    inst.toggle(true)
    vi.advanceTimersByTime(20)
    expect(inst.data.mounted).toBe(true)
    expect(inst.data.entered).toBe(true)
    vi.advanceTimersByTime(400)
    expect(inst.data.mounted).toBe(true)
    expect(inst.data.entered).toBe(true)
  })

  it('attached 初值 true 自动打开并从 menus 生成 rows；detached 清理未触发的定时器', () => {
    const inst = mount({ show: true, menus: [{ key: 'a', label: '菜单 A' }] })
    inst.attached()
    expect(inst.data.rows).toEqual([
      { key: 'a', label: '菜单 A', desc: '', warn: false, disabled: false, openType: '' },
    ])
    expect(inst.data.mounted).toBe(true)
    vi.advanceTimersByTime(20)
    expect(inst.data.entered).toBe(true)

    inst.toggle(false)
    inst.detached()
    vi.advanceTimersByTime(400)
    expect(inst.data.mounted).toBe(true)
  })

  it('标题可选：未配 / 纯空白时 titleText 为空（整块不渲染）；配置后 trim 展示', () => {
    const blank = mount({ show: false, title: '   ' })
    blank.attached()
    expect(blank.data.titleText).toBe('')

    const titled = mount({ show: true, title: '  分享这一句  ' })
    titled.attached()
    expect(titled.data.titleText).toBe('分享这一句')
    expect(titled.data.mounted).toBe(true)

    titled.syncTitle('  新标题  ')
    expect(titled.data.titleText).toBe('新标题')
    titled.syncTitle(' \t ')
    expect(titled.data.titleText).toBe('')
    titled.syncTitle(undefined)
    expect(titled.data.titleText).toBe('')
  })
})

describe('action-sheet 的关闭路径', () => {
  it('点菜单自关闭，先抛 select 再抛 close，detail 带 key / index / item；重复点击不再抛', () => {
    const inst = mount({
      show: true,
      menus: [
        { key: 'forward', label: '转发给好友' },
        { label: '删除', desc: '删除后不可恢复', warn: true },
      ],
    })
    inst.attached()
    inst.onItemTap(tap(0))
    expect(inst.data.show).toBe(false)
    expect(inst.events.map((e) => e.name)).toEqual(['select', 'close'])
    expect(inst.events[0]?.detail).toEqual({
      key: 'forward',
      index: 0,
      item: { key: 'forward', label: '转发给好友', desc: '', warn: false, disabled: false, openType: '' },
    })
    expect(inst.events[1]?.detail).toMatchObject({ source: 'select', key: 'forward', index: 0 })

    inst.onItemTap(tap(0))
    expect(inst.events).toHaveLength(2)
  })

  it('禁用项、越界下标、空列表都不响应；可点项仍走 normal 流程', () => {
    const inst = mount({
      show: true,
      menus: [
        { key: 'off', label: '禁用', disabled: true },
        { key: 'ok', label: '可用' },
      ],
    })
    inst.attached()
    inst.onItemTap(tap(0))
    inst.onItemTap(tap(9))
    inst.onItemTap(tap(undefined))
    expect(inst.data.show).toBe(true)
    expect(inst.events).toHaveLength(0)

    inst.onItemTap(tap(1))
    expect(inst.data.show).toBe(false)
    expect(inst.events.map((e) => e.name)).toEqual(['select', 'close'])
    expect(inst.events[0]?.detail).toMatchObject({ key: 'ok', index: 1 })
  })

  it('openType=share 的菜单项走同一条 select → close 流程，detail 带 openType', () => {
    const inst = mount({
      show: true,
      menus: [
        { key: 'forward', label: '转发金句给好友', openType: 'share' },
        { key: 'card', label: '生成金句分享卡' },
      ],
    })
    inst.attached()
    inst.onItemTap(tap(0))
    expect(inst.data.show).toBe(false)
    expect(inst.events.map((e) => e.name)).toEqual(['select', 'close'])
    expect(inst.events[0]?.detail).toEqual({
      key: 'forward',
      index: 0,
      item: { key: 'forward', label: '转发金句给好友', desc: '', warn: false, disabled: false, openType: 'share' },
    })
    expect(inst.events[1]?.detail).toMatchObject({ source: 'select', key: 'forward', index: 0 })
  })

  it('maskClosable=false 点遮罩无反应；true 抛 close(mask)；取消抛 close(cancel)', () => {
    const locked = mount({ show: true, maskClosable: false })
    locked.attached()
    locked.onMaskTap()
    expect(locked.data.show).toBe(true)
    expect(locked.events).toHaveLength(0)

    const mask = mount({ show: true })
    mask.attached()
    mask.onMaskTap()
    expect(mask.data.show).toBe(false)
    expect(mask.events).toEqual([{ name: 'close', detail: { source: 'mask' } }])
    mask.onMaskTap()
    expect(mask.events).toHaveLength(1)

    const cancel = mount({ show: true })
    cancel.attached()
    cancel.onCancelTap()
    expect(cancel.data.show).toBe(false)
    expect(cancel.events).toEqual([{ name: 'close', detail: { source: 'cancel' } }])
    cancel.onCancelTap()
    expect(cancel.events).toHaveLength(1)
  })

  it('show 不是 true 时 dismiss 直接返回 false，取消 / 菜单都不发事件', () => {
    const inst = mount({ show: false, menus: [{ key: 'a', label: 'A' }] })
    inst.attached()
    expect(inst.dismiss()).toBe(false)
    inst.onCancelTap()
    inst.onMaskTap()
    inst.onItemTap(tap(0))
    expect(inst.events).toHaveLength(0)
  })
})
