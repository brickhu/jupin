import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-select.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const FLAT = WXML.replace(/\s+/g, ' ')
const TS = read('ui-select.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-select.json')) as Record<string, unknown>

/**
 * ⭐ ui-select 的守门：原生 picker 的能力原样透传；箭头尺寸与容器是固定规格。
 */
describe('ui-select 契约', () => {
  it('component JSON：apply-shared + 注册 ui-icon；不新建 WXSS', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(JSON_SRC.usingComponents).toMatchObject({ 'ui-icon': '/components/ui-icon/ui-icon' })
    expect(existsSync(DIR + 'ui-select.wxss')).toBe(false)
  })

  it('原生 picker：selector/date、值、范围、disabled 与 change 都透传', () => {
    expect(FLAT).toMatch(/<picker\b/)
    for (const attr of [
      'mode="{{mode}}"',
      'range="{{options}}"',
      'value="{{value}}"',
      'start="{{start}}"',
      'end="{{end}}"',
      'disabled="{{disabled}}"',
      'bindchange="onChange"',
    ]) {
      expect(FLAT, attr).toContain(attr)
    }
    expect(TS).toContain("this.triggerEvent('change', e.detail)")
    expect(TS).toContain('if (this.data.disabled) return')
  })

  it('控件 text-sm / 高 64rpx；箭头 12×12px 装在 24×24px 居中容器里', () => {
    expect(FLAT).toContain('h-64 flex items-center gap-sm text-sm')
    expect(FLAT).toContain('w-48 h-48 flex-none flex items-center justify-center')
    expect(FLAT).toContain('name="mdi:chevron-right"')
    expect(FLAT).toContain('text-xs leading-none rotate-90')
    expect(FLAT).toContain('{{display || placeholder}}')
  })
})
