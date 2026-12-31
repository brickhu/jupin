import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 浏览态短按词块 = `wordplay`（页面直接播单词发音，不弹词卡）；
 * 长按仍是 `wordtap`（词卡 / 词级评分明细）；confirm 短按改发 `wordscoreplay`（播这一把的词音 + 提示条）。
 * 这里把组件配置当真跑一遍（`Component()` 捕获后造实例），不只查源码字符串。
 */

type Ev = { name: string; detail: unknown }
let cfg: {
  data: Record<string, unknown>
  methods: Record<string, (...args: never[]) => unknown>
} | null = null
let events: Ev[] = []

function make(phase = 'idle'): Record<string, any> {
  const def = cfg!
  const data = JSON.parse(JSON.stringify(def.data)) as Record<string, any>
  data.phase = phase
  data.slideLoading = false
  data.scratch.item = {
    articleId: 'a1',
    text: 'Hello, world.',
    words: ['"Hello,"', 'world.'],
    fav: false,
  }
  const inst: Record<string, any> = { data }
  inst.setData = (patch: Record<string, unknown>) => Object.assign(data, patch)
  inst.triggerEvent = (name: string, detail: unknown) => events.push({ name, detail })
  for (const [name, fn] of Object.entries(def.methods)) inst[name] = fn.bind(inst)
  return inst
}

beforeEach(() => {
  events = []
  cfg = null
  vi.stubGlobal('Component', (c: typeof cfg) => {
    cfg = c
  })
  vi.stubGlobal('wx', {
    vibrateShort: vi.fn(),
    getMenuButtonBoundingClientRect: () => ({ top: 48, height: 32 }),
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 812 }),
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 812 }),
  })
  vi.resetModules()
})

describe('浏览态短按单词 ⇒ wordplay（只听发音，不弹面板）', () => {
  it('idle 短按发 wordplay（带清洗后的词），不走原来的 onSlideTap 暂停/继续', async () => {
    await import('./player')
    const p = make('idle')
    const slideTap = vi.fn()
    p.onSlideTap = slideTap

    p.onWordTap({ detail: { index: 0 } })

    expect(events).toEqual([
      { name: 'wordplay', detail: { articleId: 'a1', word: 'Hello', index: 0 } },
    ])
    expect(slideTap).not.toHaveBeenCalled()
    /** 单击立即发音：不挂 260ms 的"等双击"定时器 */
    expect(p.data.scratch.tapTimer).toBeNull()
  })

  it('双击的既有口径不变：第一下立刻 wordplay，第二下改收藏、不再重播', async () => {
    await import('./player')
    const p = make('idle')

    p.onWordTap({ detail: { index: 0 } })
    p.onWordTap({ detail: { index: 0 } })

    expect(events.map((e) => e.name)).toEqual(['wordplay', 'statechange'])
    expect(events[1]!.detail).toEqual({ kind: 'favorite', articleId: 'a1', fav: true })
  })

  it('⭐ 带逐词时间锚点也只发词：浏览态点词走词典发音，事件不传 startMs / endMs', async () => {
    await import('./player')
    const p = make('idle')
    p.data.scratch.item.wordStartMs = [100]
    p.data.scratch.item.wordEndMs = [900]

    p.onWordTap({ detail: { index: 1 } })

    expect(events).toEqual([
      { name: 'wordplay', detail: { articleId: 'a1', word: 'world', index: 1 } },
    ])
  })

  it('长按仍发 wordtap + 轻震；长按后的补发 tap 被吞掉（不发音）', async () => {
    await import('./player')
    const p = make('idle')

    p.onWordLongPress({ detail: { index: 0 } })
    p.onWordTap({ detail: { index: 0 } })

    expect(events).toEqual([
      { name: 'wordtap', detail: { articleId: 'a1', word: 'Hello', index: 0 } },
    ])
    expect((wx as unknown as { vibrateShort: ReturnType<typeof vi.fn> }).vibrateShort).toHaveBeenCalledWith({
      type: 'light',
    })
  })

  it('confirm 短按发 wordscoreplay（这一把的词音 + 提示条），不发 wordtap / wordplay', async () => {
    await import('./player')
    const p = make('confirm')

    p.onWordTap({ detail: { index: 1 } })

    expect(events).toEqual([
      { name: 'wordscoreplay', detail: { articleId: 'a1', word: 'world', index: 1 } },
    ])
  })

  it('前端兜底拆分词块：点/长按用子词查词，但下标仍是原 token', async () => {
    await import('./player')
    const p = make('idle')
    p.data.scratch.item.words = ['gracefully—and']

    p.onWordTap({ detail: { index: 0, text: 'gracefully' } })
    expect(events).toEqual([
      { name: 'wordplay', detail: { articleId: 'a1', word: 'gracefully', index: 0 } },
    ])

    events = []
    p.onWordLongPress({ detail: { index: 0, text: 'and' } })
    expect(events).toEqual([
      { name: 'wordtap', detail: { articleId: 'a1', word: 'and', index: 0 } },
    ])
  })

  it('confirm 长按仍发 wordtap（打开词级评分明细）', async () => {
    await import('./player')
    const p = make('confirm')

    p.onWordLongPress({ detail: { index: 1 } })

    expect(events).toEqual([
      { name: 'wordtap', detail: { articleId: 'a1', word: 'world', index: 1 } },
    ])
  })

  it('recorded / checking 短按词块不出声（与点空白一致）', async () => {
    await import('./player')
    for (const phase of ['recorded', 'checking']) {
      events = []
      make(phase).onWordTap({ detail: { index: 0 } })
      expect(events).toEqual([])
    }
  })

  it('slideLoading（还在等新一句）时短按不发音，避免播到上一句的词', async () => {
    await import('./player')
    const p = make('idle')
    p.data.slideLoading = true

    p.onWordTap({ detail: { index: 0 } })

    expect(events).toEqual([])
  })
})
