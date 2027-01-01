import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-input.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const TS = read('ui-input.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const JSON_SRC = JSON.parse(read('ui-input.json')) as Record<string, unknown>

/**
 * ⭐ ui-input 的守门：单行输入的唯一实现，调用方只认这一份契约。
 *
 * ⚠️ 这里最容易静默失效的两处：
 *    · 属性没绑到原生 input 上 → 微信昵称能力 / 数字键盘 / 长度限制悄悄没了；
 *    · 事件没 triggerEvent → 输入了但调用方 state 不更新（不报错、只是"按钮点不动"）。
 */
describe('ui-input 契约', () => {
  it('component JSON：apply-shared + component（样式隔离不能丢）', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('不新建 WXSS —— 样式只走 UnoCSS', () => {
    expect(existsSync(DIR + 'ui-input.wxss')).toBe(false)
  })

  it('原生 input 的能力逐项透传', () => {
    for (const attr of [
      'type="{{type}}"',
      'value="{{value}}"',
      'maxlength="{{maxlength}}"',
      'placeholder="{{placeholder}}"',
      'focus="{{focus}}"',
      'disabled="{{disabled}}"',
      'confirm-type="{{confirmType}}"',
      'placeholder-class="text-page-on/50"',
    ]) {
      expect(WXML, attr).toContain(attr)
    }
    expect(WXML).toContain("{{align === 'right' ? 'text-right' : 'text-left'}}")
    expect(WXML).toContain('h-2n text-sm text-page-on')
    expect(WXML).toContain("{{disabled ? 'opacity-50' : ''}}")
    expect(WXML).toMatch(/<input\b/)
  })

  it('默认值贴近原生：text / 140 / 左对齐 / done', () => {
    expect(TS).toContain("type: { type: String, value: 'text' }")
    expect(TS).toContain('maxlength: { type: Number, value: 140 }')
    expect(TS).toContain("align: { type: String, value: 'left' }")
    expect(TS).toContain("confirmType: { type: String, value: 'done' }")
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
