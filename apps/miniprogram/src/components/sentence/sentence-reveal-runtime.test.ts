import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Cfg = {
  properties: Record<string, { value?: unknown }>
  data: Record<string, unknown>
  observers: Record<string, Function>
  methods: Record<string, Function>
  lifetimes?: Record<string, Function>
}
let cfg: Cfg | null = null

function mount(props: Record<string, unknown> = {}): Record<string, any> {
  const def = cfg as Cfg
  const data: Record<string, any> = JSON.parse(JSON.stringify(def.data ?? {}))
  for (const [key, p] of Object.entries(def.properties ?? {})) data[key] = p.value
  Object.assign(data, props)
  const inst: Record<string, any> = { data }
  inst.setData = (patch: Record<string, unknown>, cb?: () => void) => {
    Object.assign(data, patch)
    cb?.()
  }
  for (const [name, fn] of Object.entries(def.methods ?? {})) inst[name] = (fn as Function).bind(inst)
  for (const [name, fn] of Object.entries(def.lifetimes ?? {})) inst[name] = (fn as Function).bind(inst)
  /** 模拟属性变化时微信触发 observer */
  inst.changeProp = (key: string, value: unknown) => {
    data[key] = value
    const fn = def.observers?.[key]
    if (fn) (fn as Function).call(inst)
  }
  return inst
}

beforeEach(() => {
  cfg = null
  vi.useFakeTimers()
  vi.stubGlobal('Component', (c: Cfg) => {
    cfg = c
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('sentence · 评分词块 CSS transition 的 reveal 节奏', () => {
  it('⭐ 挂载时先透明渲染，下一拍才打开 revealed（首屏也能触发 transition）', async () => {
    await import('./sentence')
    const inst = mount({ reveal: true, parts: [{ word: 'Hello' }, { word: 'world' }] })
    inst.attached()
    expect(inst.data.viewParts.length).toBeGreaterThan(0)
    expect(inst.data.revealed).toBe(false)
    vi.runAllTimers()
    expect(inst.data.revealed).toBe(true)
    inst.detached()
  })

  it('⭐ 外部 reveal=false 立即复位到透明，再置于 true 后下一拍重新打开', async () => {
    await import('./sentence')
    const inst = mount({ reveal: true, parts: [{ word: 'Hello' }] })
    inst.attached()
    vi.runAllTimers()
    expect(inst.data.revealed).toBe(true)

    inst.changeProp('reveal', false)
    expect(inst.data.revealed).toBe(false)

    inst.changeProp('reveal', true)
    expect(inst.data.revealed).toBe(false)
    vi.runAllTimers()
    expect(inst.data.revealed).toBe(true)
    inst.detached()
  })

  it('reveal=false 时不会偷偷把 revealed 打开', async () => {
    await import('./sentence')
    const inst = mount({ reveal: false, parts: [{ word: 'Hello' }] })
    inst.attached()
    vi.runAllTimers()
    expect(inst.data.revealed).toBe(false)
    inst.detached()
  })
})
