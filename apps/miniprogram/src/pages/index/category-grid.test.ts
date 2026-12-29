import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('../../components/category-sheet/category-sheet.wxml', import.meta.url), 'utf-8')

describe('分类浏览 · 3 列网格', () => {
  it('⭐ flex 三列，不靠手算固定宽度', () => {
    expect(WXML).toContain('flex flex-wrap gap-3')
    expect(WXML).toContain('flex:1 1 28%')
    expect(WXML).not.toContain('grid grid-cols-3')
  })

  it('⭐⭐ 顶部搜索框是「长得像搜索框的按钮」，不是输入框', () => {
    /** 点它只负责进搜索二级页；真正的输入框在二级页（打开即聚焦、键盘弹起） */
    expect(WXML).not.toContain('<input')
    expect(WXML).toMatch(/<view[^>]*bindtap="onSearch"/)
    expect(WXML).toContain('{{copy.searchQuotes}}')
  })

  it('⭐ 分类格子与搜索框底色都是 page-2', () => {
    expect(WXML).toMatch(/class="[^"]*\bbg-page-2\b[^"]*"[^>]*data-tag=/)
    expect(WXML).toMatch(/class="[^"]*bg-page-2[^"]*"[^>]*bindtap="onSearch"/)
  })
})
