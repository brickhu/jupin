import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const COMPONENTS = fileURLToPath(new URL('../', import.meta.url))
const read = (p: string) => readFileSync(COMPONENTS + p, 'utf-8')
const SHELL = '/components/half-screen-dialog/half-screen-dialog'
const CONSUMERS = ['user-sheet', 'category-sheet', 'word-sheet', 'word-score-sheet']

/** 旧 bottom-sheet 封装组件迁到 half-screen-dialog 的外壳守门；quote-share 改由 action-sheet 承载。 */
describe('bottom-sheet → half-screen-dialog 迁移', () => {
  it.each(CONSUMERS)('%s 用 half-screen-dialog 外壳，且不再依赖 bottom-sheet', (name) => {
    const json = JSON.parse(read(name + '/' + name + '.json')) as { usingComponents: Record<string, string> }
    expect(json.usingComponents['half-screen-dialog']).toBe(SHELL)
    expect(json.usingComponents['bottom-sheet']).toBeUndefined()
    const wxml = read(name + '/' + name + '.wxml')
    expect(wxml).toContain('<half-screen-dialog')
    expect(wxml).toContain('</half-screen-dialog>')
    expect(wxml).not.toContain('<bottom-sheet')
  })

  it('两个长内容组件用 half-screen 的 titlebar/content 槽位，不再自己套 scroll-view', () => {
    for (const name of ['word-sheet', 'word-score-sheet']) {
      const wxml = read(name + '/' + name + '.wxml')
      expect(wxml).toContain('slot="titlebar"')
      expect(wxml).toContain('slot="content"')
      expect(wxml).not.toContain('<scroll-view')
    }
    expect(read('word-sheet/word-sheet.wxml')).toContain('slot="footer"')
  })

  it('index 不再给旧组件传 safeBottom；half-screen 统一接管底部安全区', () => {
    const page = read('../pages/index/index.wxml')
    expect(page).toContain('<user-sheet show="{{userSheetVisible}}"')
    expect(page).not.toContain('safe-bottom')
    expect(read('user-sheet/user-sheet.ts')).not.toContain('safeBottom')
    expect(read('category-sheet/category-sheet.ts')).not.toContain('safeBottom')
  })

  it('用户面板是 grabber + fit-content；分类面板是 grabber + large（不设 height）', () => {
    const user = read('user-sheet/user-sheet.wxml')
    const category = read('category-sheet/category-sheet.wxml')
    expect(user).toContain('<half-screen-dialog show="{{show}}" mode="fit-content" grabber="{{true}}" bind:close="onClose">')
    expect(user).not.toContain('height=')
    expect(category).toContain('<half-screen-dialog show="{{show}}" mode="large" grabber="{{true}}" bind:close="onClose">')
    expect(category).not.toContain('height=')
  })

  it('用户面板头像行顶部边距 0；分类面板搜索框顶部边距 8px', () => {
    const user = read('user-sheet/user-sheet.wxml')
    const category = read('category-sheet/category-sheet.wxml')
    expect(user).toContain('<view class="flex items-center pb-md">')
    expect(user).not.toContain('pt-[20rpx]')
    expect(category).toContain('px-md pt-[8px]')
    expect(category).not.toContain('pt-xs')
  })

  it('half-screen 的 show 观察者承接旧 bottom-sheet 的 overlayPause 自动登记', () => {
    const ts = read('half-screen-dialog/half-screen-dialog.ts')
    expect(ts).toContain('overlayPause.overlayShown()')
    expect(ts).toContain('overlayPause.overlayHidden()')
    expect(ts).toContain('overlayCounted')
  })
})
