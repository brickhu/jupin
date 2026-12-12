import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('index.wxml', import.meta.url), 'utf-8')

describe('分类浏览 · 3 列网格', () => {
  it('⭐ 用 grid-cols-3，不靠手算固定宽度', () => {
    expect(WXML).toContain('grid grid-cols-3 gap-[24rpx]')
    expect(WXML).not.toContain('calc((100%_-_40rpx)/3)')
  })
})
