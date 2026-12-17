import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-field.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const TS = read('ui-field.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-field.json')) as Record<string, unknown>

/**
 * ⭐ ui-field 的守门：统一输入行的尺寸 / 间距，以及错误态 label 的统一红色。
 * ⚠️ 两种排布都要在：默认同行（标签左、控件右），多行文本的 vertical=true（标签在上）。
 */
describe('ui-field 契约', () => {
  it('component JSON：apply-shared + component（样式隔离不能丢）', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('不新建 WXSS —— 样式只走 UnoCSS', () => {
    expect(existsSync(DIR + 'ui-field.wxss')).toBe(false)
  })

  it('有标签与控件槽，且标签为空时不画空块', () => {
    expect(WXML).toMatch(/<slot\s*\/>/)
    expect(WXML).toContain('wx:if="{{label}}"')
  })

  it('标准行：py-sm / px-xs、gap-sm、text-sm、label 24% 且最小 144rpx', () => {
    for (const cls of [
      'flex items-center gap-sm py-sm px-xs',
      'w-[24%] min-w-144 flex-none box-border',
      'text-sm leading-[36rpx]',
      'flex-1 min-w-0',
      "vertical ? 'w-full' : 'w-[24%] min-w-144 flex-none box-border'",
    ]) {
      expect(WXML).toContain(cls)
    }
  })

  it('错误态统一由 error 驱动：label（含必填星号）变红；禁用整行淡化', () => {
    expect(WXML).toContain("{{error ? 'text-error' : 'text-page-on'}}")
    expect(WXML).toContain('wx:if="{{required}}"')
    expect(WXML).toContain("{{disabled ? 'opacity-50' : ''}}")
  })

  it('声明排布 / 校验 / 禁用属性；根节点虚拟化，不新增宿主层', () => {
    expect(TS).toContain('options: { virtualHost: true }')
    expect(TS).toContain('label: { type: String, value: \'\' }')
    expect(TS).toContain('vertical: { type: Boolean, value: false }')
    expect(TS).toContain('required: { type: Boolean, value: false }')
    expect(TS).toContain('error: { type: Boolean, value: false }')
    expect(TS).toContain('disabled: { type: Boolean, value: false }')
  })
})
