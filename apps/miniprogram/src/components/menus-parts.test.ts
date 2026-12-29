import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const ITEM_TS = read('menu-item/menu-item.ts')
const ITEM_WXML = read('menu-item/menu-item.wxml')
const MENUS_TS = read('menus/menus.ts')
const MENUS_WXML = read('menus/menus.wxml')

describe('menus / menu-item', () => {
  it('⭐ 单条菜单：icon / text / label / disabled，点击抛 select', () => {
    for (const key of ['menuKey', 'icon', 'text', 'label', 'disabled']) {
      expect(ITEM_TS).toContain(key + ': { type:')
    }
    expect(ITEM_TS).toContain("triggerEvent('tap-item', { key: this.data.menuKey })")
    expect(ITEM_WXML).toContain('name="{{icon}}"')
    expect(ITEM_WXML).toContain('{{text}}')
    expect(ITEM_WXML).toContain('{{label}}')
    expect(ITEM_WXML).toContain("{{disabled ? 'opacity-40' : ''}}")
  })

  it('⭐ 菜单组只渲染数组并向上转发 select', () => {
    expect(MENUS_TS).toContain('menus: { type: Array')
    expect(MENUS_TS).toContain("triggerEvent('tap-item', e.detail)")
    expect(MENUS_WXML).toContain('wx:for="{{menus}}"')
    expect(MENUS_WXML).toContain('last__border-b-transparent')
    expect(MENUS_WXML).toContain('bind:tap-item="onTapItem"')
  })

  it('⭐ 两个宿主共用，且组件 0 WXSS', () => {
    expect(read('user-sheet/user-sheet.wxml')).toContain('<menus menus="{{menu}}"')
    expect(read('category-sheet/category-sheet.wxml')).toContain('<menus menus="{{otherMenus}}"')
    expect(existsSync(DIR + 'menu-item/menu-item.wxss')).toBe(false)
    expect(existsSync(DIR + 'menus/menus.wxss')).toBe(false)
  })

  it('⭐ 用户面板「我的跟读」用统一 ui-icon + coolicons:chat-circle-quote-sharp', () => {
    expect(read('user-sheet/user-sheet.ts')).toContain(
      "{ key: 'participations', icon: 'coolicons:chat-circle-quote-sharp'",
    )
    expect(ITEM_WXML).toContain('<ui-icon')
    expect(ITEM_WXML).toContain('name="{{icon}}"')
    expect(read('../lib/icon-names.ts')).toContain("'coolicons:chat-circle-quote-sharp'")
  })

  it('⭐ 用户面板「我喜欢的金句」用空心桃心', () => {
    expect(read('user-sheet/user-sheet.ts')).toContain(
      "{ key: 'collection', icon: 'local:heart-outline'",
    )
    expect(read('../lib/icon-names.ts')).toContain("'local:heart-outline'")
  })

  it('⭐ 用户面板「生词复习」右侧显示到期待复习数，0 也显示 0', () => {
    const src = read('user-sheet/user-sheet.ts')
    expect(src).toContain('vocab: this.data.vocabDueCount')
    expect(src).toContain("const auto = n === undefined ? '' : String(n)")
    expect(src).not.toContain('todaySpace')
    expect(src).toContain('vocabDueCount: 0')
    expect(src).toContain('vocabDueCount: vocab.value.dueCount')
  })
})
