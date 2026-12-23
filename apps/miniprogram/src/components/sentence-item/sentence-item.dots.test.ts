import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 金句复述分段数据：sentence-item 把每个音节 / 整词按「字母数字段（隐藏 + 圆点）」与
 * 「词内标点段（显示、无圆点）」拆开（WXML 的 wx:for 只认视图数据）。
 * 绝对覆盖不改宽度靠 WXML 的定位类保证（见 sentence-parts.test.ts）；这里锁分段与圆点颗数。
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

describe('sentence-item · 金句复述分段数据', () => {
  it("you're：撇号单独成段且不隐藏、无圆点；两侧字母段隐藏并一字符一颗圆点", async () => {
    await import('./sentence-item')
    const inst = makeInstance()
    const d = inst.data as Record<string, unknown>
    d.syllables = [{ pre: '', lead: 'y', rest: "ou're" }]
    d.text = "you're"
    ;(inst.syncDots as () => void)()
    const segs = [
      { text: 'you', hide: true, dots: [0, 1, 2] },
      { text: "'", hide: false, dots: [] },
      { text: 're', hide: true, dots: [0, 1] },
    ]
    const view = d.viewSyllables as { segments: typeof segs }[]
    expect(view).toHaveLength(1)
    expect(view[0]?.segments).toEqual(segs)
    expect(d.textSegments).toEqual(segs)
  })

  it('多音节各自分段；没有音节时 viewSyllables 为空，整词 text 仍保留词内标点', async () => {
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
    const view = d.viewSyllables as { segments: { hide: boolean; dots: number[] }[] }[]
    expect(view.map((s) => s.segments.map((x) => x.dots.length))).toEqual([[2], [6], [2]])
    expect(d.textSegments).toEqual([{ text: 'absolutely', hide: true, dots: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }])

    d.syllables = []
    d.text = "don't"
    ;(inst.syncDots as () => void)()
    expect(d.viewSyllables).toEqual([])
    expect(d.textSegments).toEqual([
      { text: 'don', hide: true, dots: [0, 1, 2] },
      { text: "'", hide: false, dots: [] },
      { text: 't', hide: true, dots: [0] },
    ])
  })

  it('监听 syllables, text 与 attached 都会刷新分段数据', async () => {
    await import('./sentence-item')
    const c = cfg as unknown as { observers: Record<string, unknown>; lifetimes: Record<string, unknown> }
    expect(Object.keys(c.observers)).toContain('syllables, text')
    expect(Object.keys(c.lifetimes)).toContain('attached')
  })
})
