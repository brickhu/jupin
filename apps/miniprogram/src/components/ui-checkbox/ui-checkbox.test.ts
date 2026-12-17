import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-checkbox.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const FLAT = WXML.replace(/\s+/g, ' ')
const TS = read('ui-checkbox.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-checkbox.json')) as Record<string, unknown>

describe('ui-checkbox 契约', () => {
  it('受控勾选：只抛 change，禁用时不吃点击；命中区 24px / 可见圆 20px', () => {
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(JSON_SRC.usingComponents).toMatchObject({ 'ui-icon': '/components/ui-icon/ui-icon' })
    expect(existsSync(DIR + 'ui-checkbox.wxss')).toBe(false)
    expect(FLAT).toContain('w-48 h-48')
    expect(FLAT).toContain('w-40 h-40')
    expect(FLAT).toContain('catchtap="onTap"')
    expect(FLAT).toContain('aria-role="checkbox"')
    expect(FLAT).toContain('name="mdi:check"')
    expect(TS).toContain('if (this.data.disabled) return')
    expect(TS).toContain("this.triggerEvent('change', { checked: !this.data.checked })")
  })
})
