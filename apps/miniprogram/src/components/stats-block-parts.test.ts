import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const TS = read('stats-block/stats-block.ts')
const WXML = read('stats-block/stats-block.wxml')

describe('stats-block', () => {
  it('⭐ 统一卡：label / value / chart / icon / emoji', () => {
    expect(TS).toContain("label: { type: String")
    expect(TS).toContain("value: { type: String")
    expect(TS).toContain("chart: { type: String")
    expect(TS).toContain("icon: { type: String")
    expect(TS).toContain("emoji: { type: String")
    expect(WXML).toContain('{{label}}')
    expect(WXML).toContain('{{value}}')
    expect(WXML).toContain('bg-surface')
    expect(WXML).toContain('text-surface-on')
    expect(TS).toContain("externalClasses: ['custom-class', 'label-class', 'value-class', 'icon-class']")
    expect(WXML).toContain('custom-class')
    expect(WXML).toContain('label-class')
    expect(WXML).toContain('value-class')
    expect(WXML).toContain('icon-class')
  })

  it('⭐ chart / icon / emoji 三选一，且无 WXSS', () => {
    expect(WXML).toContain('wx:if="{{chart}}"')
    expect(WXML).toContain('wx:elif="{{icon}}"')
    expect(WXML).toContain('wx:elif="{{emoji}}"')
    expect(TS).toContain('virtualHost: true')
    expect(TS).not.toContain('tone:')
    expect(TS).not.toContain('emphasis:')
    expect(existsSync(DIR + 'stats-block/stats-block.wxss')).toBe(false)
  })
})
