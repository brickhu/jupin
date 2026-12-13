import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('../../components/category-panel/category-panel.wxml', import.meta.url), 'utf-8')

describe('分类浏览 · 3 列网格', () => {
  it('⭐ flex 三列，不靠手算固定宽度', () => {
    expect(WXML).toContain('flex flex-wrap gap-[24rpx]')
    expect(WXML).toContain('flex:1 1 28%')
    expect(WXML).not.toContain('grid grid-cols-3')
  })
})
