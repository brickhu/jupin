import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')
const TS = read('best-share.ts')
const WXML = read('best-share.wxml')
const JSON_SRC = JSON.parse(read('best-share.json')) as {
  usingComponents?: Record<string, string>
}
const SHARE_BEST = readFileSync(new URL('../../lib/share-best.ts', import.meta.url), 'utf-8')

let config: any

beforeAll(async () => {
  const g = globalThis as unknown as { Component?: (c: any) => void }
  const old = g.Component
  g.Component = (c: any) => {
    config = c
  }
  await import('./best-share')
  if (old === undefined) delete g.Component
  else g.Component = old
})

describe('best-share 的 action-sheet 封装', () => {
  it('只用自研 action-sheet，不配标题；没有原生 wx.showActionSheet', () => {
    expect(JSON_SRC.usingComponents).toEqual({
      'action-sheet': '/components/action-sheet/action-sheet',
    })
    expect(WXML).toContain('<action-sheet show="{{show}}" menus="{{menus}}" bind:select="onSelect" bind:close="onClose" />')
    expect(WXML).not.toContain('title=')
    expect(TS).not.toContain('wx.showActionSheet')
    expect(SHARE_BEST).not.toContain('wx.showActionSheet')
    expect(SHARE_BEST).not.toContain('showActionSheet')
  })

  it('菜单两项与原选项文案一致，plain / voice 映射成 withVoice', () => {
    expect(config.data.menus).toEqual([
      { key: 'plain', label: '分享最佳战绩' },
      { key: 'voice', label: '分享最佳战绩及语音' },
    ])
    expect(TS).toContain("key: 'plain'")
    expect(TS).toContain("key: 'voice'")
    expect(TS).toContain("withVoice: key === 'voice'")
  })

  it('allowVoice=false 时只保留不带语音的菜单，并忽略 voice 选择', () => {
    const events: Array<{ name: string; detail: unknown }> = []
    const inst: any = {
      data: { ...config.data, allowVoice: false, articleId: 'a1' },
      setData: (patch: Record<string, unknown>) => Object.assign(inst.data, patch),
      triggerEvent: (name: string, detail: unknown) => events.push({ name, detail }),
    }
    for (const [name, fn] of Object.entries(config.methods)) inst[name] = (fn as any).bind(inst)
    config.properties.allowVoice.observer.call(inst, false)
    expect(inst.data.menus).toEqual([{ key: 'plain', label: '分享最佳战绩' }])
    inst.onSelect({ detail: { key: 'voice' } })
    inst.onSelect({ detail: { key: 'plain' } })
    expect(events).toEqual([{ name: 'pick', detail: { articleId: 'a1', withVoice: false } }])
  })
})

describe('best-share 的事件契约', () => {
  it('只抛 pick / 透传 close；页面自己取 canvas 并出卡', () => {
    const events: Array<{ name: string; detail: unknown }> = []
    const inst: any = {
      data: { ...config.data, articleId: 'article-1' },
      triggerEvent: (name: string, detail: unknown) => events.push({ name, detail }),
    }
    for (const [name, fn] of Object.entries(config.methods)) inst[name] = (fn as any).bind(inst)

    inst.onSelect({ detail: { key: 'plain' } })
    inst.onSelect({ detail: { key: 'voice' } })
    inst.onSelect({ detail: { key: 'other' } })
    inst.onClose()
    expect(events).toEqual([
      { name: 'pick', detail: { articleId: 'article-1', withVoice: false } },
      { name: 'pick', detail: { articleId: 'article-1', withVoice: true } },
      { name: 'close', detail: undefined },
    ])
  })
})
