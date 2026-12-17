import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const WXML = read('profile-form.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const JSON_SRC = JSON.parse(read('profile-form.json')) as {
  styleIsolation?: string
  usingComponents?: Record<string, string>
}

/**
 * ⭐ 资料表单的守门：加入页 / 修改资料页的文本输入都必须走自研组件，
 *    不让原生 input / textarea 再回到这份共用表单里。
 * ⚠️ 同时钉住微信昵称、数字键盘、自动增高等只在原生节点上生效的属性真的传下去了。
 */
describe('profile-form 的输入框全部走自研组件', () => {
  it('不再直接写原生 input / textarea', () => {
    expect(WXML).not.toMatch(/<(?:input|textarea)\b/)
  })

  it('三个自研组件都注册在 usingComponents，且组件本体 apply-shared', () => {
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(JSON_SRC.usingComponents).toMatchObject({
      'ui-field': '/components/ui-field/ui-field',
      'ui-input': '/components/ui-input/ui-input',
      'ui-textarea': '/components/ui-textarea/ui-textarea',
    })
  })

  it('昵称：微信昵称输入、长度、聚焦、右对齐、受控值与事件都保留', () => {
    expect(WXML).toContain('<ui-field label="昵称">')
    expect(WXML).toMatch(/<ui-input[^>]*type="nickname"/)
    for (const attr of [
      'maxlength="{{32}}"',
      'placeholder="填写昵称"',
      'align="right"',
      'focus="{{focusNickname}}"',
      'value="{{nickname}}"',
      'bind:input="onNickname"',
      'bind:blur="onNickname"',
    ]) {
      expect(WXML, attr).toContain(attr)
    }
  })

  it('年龄：数字键盘、3 位长度、值与输入事件都保留', () => {
    expect(WXML).toContain('<ui-field label="年龄">')
    for (const attr of [
      'type="number"',
      'maxlength="{{3}}"',
      'placeholder="6–120（选填）"',
      'value="{{ageText}}"',
      'bind:input="onAge"',
    ]) {
      expect(WXML, attr).toContain(attr)
    }
  })

  it('简介：标签在上、自动增高、200 字上限、值与输入事件都保留', () => {
    expect(WXML).toContain('<ui-field label="简介" vertical="{{true}}">')
    expect(WXML).toMatch(/<ui-textarea[^>]*maxlength="\{\{200\}\}"/)
    for (const attr of [
      'auto-height="{{true}}"',
      'placeholder="介绍一下自己（选填）"',
      'value="{{bio}}"',
      'bind:input="onBio"',
    ]) {
      expect(WXML, attr).toContain(attr)
    }
  })

  it('头像与性别也用同一套字段行，标签与控件槽不再各写一遍', () => {
    expect(WXML).toContain('<ui-field label="头像">')
    expect(WXML).toContain('<ui-field label="性别">')
    expect(WXML).toContain('open-type="chooseAvatar"')
    expect(WXML).toContain('bindchange="onGender"')
  })
})
