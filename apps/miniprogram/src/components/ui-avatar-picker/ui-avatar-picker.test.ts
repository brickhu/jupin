import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('ui-avatar-picker.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const FLAT = WXML.replace(/\s+/g, ' ')
const TS = read('ui-avatar-picker.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const WXSS = read('ui-avatar-picker.wxss')
const JSON_SRC = JSON.parse(read('ui-avatar-picker.json')) as Record<string, unknown>

describe('ui-avatar-picker 契约', () => {
  it('component JSON：apply-shared + 注册 ui-icon；只保留原生 button 皮肤重置的 WXSS（例外⑤）', () => {
    expect(JSON_SRC.component).toBe(true)
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(JSON_SRC.usingComponents).toMatchObject({ 'ui-icon': '/components/ui-icon/ui-icon' })
    expect(WXSS).toContain('例外⑤')
    expect(WXSS).toContain('.ap-button::after')
    expect(WXSS).toContain('border: none')
  })

  it('头像 88×88px、加号用图标库的 <plus> 且 24×24px；chooseAvatar 与 disabled 原样保留', () => {
    expect(FLAT).toContain('!w-176 !h-176')
    expect(FLAT).toContain('w-48 h-48 flex items-center justify-center')
    expect(FLAT).toContain('text-[48rpx]')
    expect(FLAT).toContain('name="local:plus"')
    expect(WXML).not.toContain('>+<')
    expect(FLAT).toContain('open-type="chooseAvatar"')
    expect(FLAT).toContain('bindchooseavatar="onChooseAvatar"')
    expect(FLAT).toContain('disabled="{{disabled}}"')
    expect(FLAT).toContain('wx:if="{{src}}"')
  })

  it('头像下方文案按 src 切换：无头像「添加头像」，有头像「修改头像」；aria-label 共用', () => {
    expect(FLAT).toContain('aria-label="{{actionLabel}}"')
    expect(FLAT).toContain('>{{actionLabel}}</text>')
    expect(TS).toContain(
      'const actionLabel = src ? COPY.messages.components.uiAvatarPicker.syncActionLabel : COPY.messages.common.addAvatar',
    )
    expect(TS).toContain('syncActionLabel')
    expect(TS).toContain('actionLabel: COPY.messages.common.addAvatar')
  })

  it('只抛 choose；disabled 时吞掉事件', () => {
    expect(TS).toContain('if (this.data.disabled) return')
    expect(TS).toContain("this.triggerEvent('choose', { avatarUrl })")
  })
})
