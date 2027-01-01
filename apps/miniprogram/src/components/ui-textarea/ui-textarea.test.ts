import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-textarea.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const TS = read('ui-textarea.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-textarea.json')) as Record<string, unknown>

/**
 * ⭐ ui-textarea 的守门：简介这类多行输入的唯一实现。
 * ⚠️ 和 ui-input 同一套契约：属性 / 事件必须原样过边界，否则不是"输入没反应"就是"值不更新"。
 */
describe('ui-textarea 契约', () => {
  it('component JSON：apply-shared + component（样式隔离不能丢）', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('不新建 WXSS —— 样式只走 UnoCSS', () => {
    expect(existsSync(DIR + 'ui-textarea.wxss')).toBe(false)
  })

  it('多行输入的能力逐项透传', () => {
    for (const attr of [
      'value="{{value}}"',
      'maxlength="{{maxlength}}"',
      'placeholder="{{placeholder}}"',
      'auto-height="{{autoHeight}}"',
      'focus="{{focus}}"',
      'disabled="{{disabled}}"',
      'placeholder-class="text-page-on/50"',
    ]) {
      expect(WXML, attr).toContain(attr)
    }
    expect(WXML).toContain('w-full min-h-2n text-sm text-page-on leading-[1.6]')
    expect(WXML).toContain("{{disabled ? 'opacity-50' : ''}}")
    expect(WXML).toMatch(/<textarea\b/)
  })

  it('默认值贴近原生：maxlength 140 / auto-height 关', () => {
    expect(TS).toContain('maxlength: { type: Number, value: 140 }')
    expect(TS).toContain('autoHeight: { type: Boolean, value: false }')
  })

  it('input / blur / focus / confirm 四个事件原样抛出去，另抛 valuechange 给受控表单', () => {
    for (const [native, handler] of [
      ['input', 'onInput'],
      ['blur', 'onBlur'],
      ['focus', 'onFocus'],
      ['confirm', 'onConfirm'],
    ]) {
      expect(WXML, native).toContain('bind' + native + '="' + handler + '"')
      expect(TS, native).toMatch(
        new RegExp('this\\.triggerEvent\\(\'' + native + '\', e\\.detail\\)'),
      )
    }
    expect(TS).toContain("this.triggerEvent('valuechange', e.detail)")
  })
})
