import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-field.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const TS = read('ui-field.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-field.json')) as Record<string, unknown>

/**
 * ⭐ ui-field 的守门：标签 + 控件槽，只排版不管值。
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

  it('同行排布：控件槽占满剩余宽度并靠右；vertical 时改为标签在上', () => {
    expect(WXML).toContain('flex items-center justify-between h-112 px-md')
    expect(WXML).toContain('flex-1 min-w-0 ml-[24rpx] flex justify-end')
    expect(WXML).toContain("vertical ? 'pt-[24rpx] px-md pb-md'")
    expect(WXML).toContain("vertical ? 'block mb-sm' : 'flex-none'")
  })

  it('只声明布局属性；根节点虚拟化，不新增宿主层', () => {
    expect(TS).toContain('options: { virtualHost: true }')
    expect(TS).toContain('label: { type: String, value: \'\' }')
    expect(TS).toContain('vertical: { type: Boolean, value: false }')
  })
})
