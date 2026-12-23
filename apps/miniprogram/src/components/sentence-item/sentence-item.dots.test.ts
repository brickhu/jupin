import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 金句复述圆点占位：sentence-item 把音节拆成字符数的圆点（WXML 的 wx:for 只认视图数据）。
 * 绝对覆盖不改宽度是靠 WXML 的定位类保证的（见 sentence-parts.test.ts）；这里锁数据颗数。
 */
let cfg: Record<string, unknown> | null = null

function makeInstance(): Record<string, unknown> {
  const definition = cfg as unknown as { data: Record<string, unknown>; methods: Record<string, Function> }
  const data: Record<string, unknown> = JSON.parse(JSON.stringify(definition.data ?? {}))
  const inst: Record<string, unknown> = { data }
  inst.setData = (patch: Record<string, unknown>) => {
    Object.assign(data, patch)
  }
  for (const [name, fn] of Object.entries(definition.methods ?? {})) {
    inst[name] = (fn as Function).bind(inst)
  }
  return inst
}

beforeEach(() => {
  cfg = null
  vi.stubGlobal('Component', (c: Record<string, unknown>) => {
    cfg = c
  })
  vi.resetModules()
})

describe('sentence-item · 金句复述圆点占位数据', () => {
  it('每个音节按自身字符数生成圆点；整词（无音节分支）按 text 字符数生成', async () => {
    await import('./sentence-item')
    const inst = makeInstance()
    const d = inst.data as Record<string, unknown>
    d.syllables = [
      { pre: '', lead: 'a', rest: 'b' },
      { pre: '', lead: 's', rest: 'olute' },
      { pre: '', lead: 'l', rest: 'y' },
    ]
    d.text = 'absolutely'
    ;(inst.syncDots as () => void)()
    const view = d.viewSyllables as { dots: number[]; lead: string }[]
    expect(view.map((s) => s.dots.length)).toEqual([2, 6, 2])
    expect(d.textDots).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    /** 圆点数据只是序号，不改音节文本自身 */
    expect(view.map((s) => s.lead).join('')).toBe('asl')
  })

  it('没有音节时 viewSyllables 为空；标点 / 撇号也各占一个圆点位', async () => {
    await import('./sentence-item')
    const inst = makeInstance()
    const d = inst.data as Record<string, unknown>
    d.syllables = []
    d.text = "don't"
    ;(inst.syncDots as () => void)()
    expect(d.viewSyllables).toEqual([])
    expect(d.textDots).toEqual([0, 1, 2, 3, 4])
  })

  it('监听 syllables, text 与 attached 都会刷新圆点数据', async () => {
    await import('./sentence-item')
    const c = cfg as unknown as { observers: Record<string, unknown>; lifetimes: Record<string, unknown> }
    expect(Object.keys(c.observers)).toContain('syllables, text')
    expect(Object.keys(c.lifetimes)).toContain('attached')
  })
})
