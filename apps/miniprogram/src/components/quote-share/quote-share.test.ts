import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 分享金句菜单现在挂在 action-sheet 上：
 *   · 转发项必须由 action-sheet 渲染原生 button[open-type=share]；
 *   · 生成分享卡仍走 shared 的 shareQuoteCard；外壳 close 透传给页面。
 */
const { shareQuoteCard } = vi.hoisted(() => ({
  shareQuoteCard: vi.fn(async () => undefined),
}))

vi.mock('../../lib/share-quote-run', () => ({ shareQuoteCard }))

interface ShareConfig {
  data: Record<string, any>
  properties: Record<string, { value?: unknown }>
  methods: Record<string, (this: any, ...args: any[]) => unknown>
}

let config: ShareConfig

beforeAll(async () => {
  const g = globalThis as unknown as { Component?: (c: ShareConfig) => void }
  const old = g.Component
  g.Component = (c: ShareConfig) => {
    config = c
  }
  await import('./quote-share')
  if (old === undefined) delete g.Component
  else g.Component = old
})

beforeEach(() => {
  shareQuoteCard.mockClear()
})

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')
const TS = read('quote-share.ts')
const WXML = read('quote-share.wxml')
const JSON_SRC = JSON.parse(read('quote-share.json')) as {
  usingComponents?: Record<string, string>
}

function mount(overrides: Record<string, unknown> = {}) {
  const inst: any = {
    data: { ...config.data },
    events: [] as Array<{ name: string; detail: unknown }>,
  }
  inst.setData = (patch: Record<string, unknown>) => {
    Object.assign(inst.data, patch)
  }
  inst.triggerEvent = (name: string, detail: unknown) => {
    inst.events.push({ name, detail })
  }
  for (const [name, def] of Object.entries(config.properties)) inst.data[name] = def.value
  Object.assign(inst.data, overrides)
  for (const [name, fn] of Object.entries(config.methods)) inst[name] = fn.bind(inst)
  return inst
}

describe('quote-share 的外壳与菜单', () => {
  it('改用 action-sheet，不再注册 half-screen-dialog / bottom-sheet / ui-icon', () => {
    expect(JSON_SRC.usingComponents).toEqual({
      'action-sheet': '/components/action-sheet/action-sheet',
    })
    expect(WXML).toContain('<action-sheet show="{{show}}" title="{{copy.shareQuote}}" menus="{{menus}}"')
    expect(WXML).toContain('bind:select="onSelect" bind:close="onClose"')
    expect(WXML).not.toContain('half-screen-dialog')
    expect(WXML.replace(/<!--[\s\S]*?-->/g, '')).not.toContain('<button')
    expect(TS).not.toContain('half-screen-dialog')
  })

  it('菜单是「转发金句给好友」(openType=share) + 「生成金句分享卡」，标题与事件不变', () => {
    expect(config.data.menus).toEqual([
      { key: 'forward', label: '转发金句给好友', openType: 'share' },
      { key: 'card', label: '生成金句分享卡' },
    ])
    expect(TS).toContain(
      "{ key: 'forward', label: COPY.messages.components.quoteShare.quoteShareMenusLabel, openType: 'share' }",
    )
    expect(TS).toContain("{ key: 'card', label: COPY.messages.components.quoteShare.quoteShareMenusLabel2 }")
    expect(TS).toContain("if (key !== 'card') return")
  })
})

describe('quote-share 的动作与关闭透传', () => {
  it('select(key=card) 调用 shareQuoteCard 并带齐这一句四项数据；forward 不触发生成', () => {
    const inst = mount({
      articleId: 'article-1',
      text: 'Practice makes perfect.',
      translation: '熟能生巧。',
      coverUrl: '/tmp/cover.jpg',
    })
    inst.onSelect({ detail: { key: 'forward', index: 0 } })
    expect(shareQuoteCard).not.toHaveBeenCalled()

    inst.onSelect({ detail: { key: 'card', index: 1 } })
    expect(shareQuoteCard).toHaveBeenCalledTimes(1)
    expect(shareQuoteCard).toHaveBeenCalledWith({
      articleId: 'article-1',
      text: 'Practice makes perfect.',
      translation: '熟能生巧。',
      coverUrl: '/tmp/cover.jpg',
    })
    expect(inst.events).toEqual([])
  })

  it('action-sheet 的 close（遮罩 / 取消 / 菜单 / 转发）统一透传给页面', () => {
    const inst = mount()
    inst.onClose()
    expect(inst.events).toEqual([{ name: 'close', detail: undefined }])
  })
})
