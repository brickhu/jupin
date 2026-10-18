import { describe, expect, it } from 'vitest'

import { cookieNoteOf } from './cookie-note'

/**
 * ⭐⭐ 出分面板的饼干小字（prd §7.6）—— 屏幕**永远不出现「0 🍪」**。
 * 这些断言是产品口径，不是实现细节。
 */
describe('出分面板的饼干小字', () => {
  it('⭐ 已攻克：只显示「+N 🍪」', () => {
    expect(cookieNoteOf(20, 92, 85)).toBe('，🍪 + 20')
  })

  it('⭐⭐ 没攻克：说「再高 N 分就能攻克」，且 N 按 0.1 粒度向上取整（34.8 / 线 85 → 51）', () => {
    expect(cookieNoteOf(0, 34.8, 85)).toBe('，再高 51 分就能攻克')
  })

  it('⭐ 攻克线是个人最好时同理（最好 90、这次 88 → 还差 3 分）', () => {
    expect(cookieNoteOf(0, 88, 90)).toBe('，再高 3 分就能攻克')
  })

  it('⭐⭐ cookies 缺失（-1）⇒ 整块不渲染', () => {
    expect(cookieNoteOf(-1, 92, 85)).toBe('')
  })

  it('⚠️ 没有攻克线也没拿到 ⇒ 不编一个数', () => {
    expect(cookieNoteOf(0, 34.8, -1)).toBe('')
  })

  it('⚠️ 屏幕上永远不出现「0 🍪」', () => {
    expect(cookieNoteOf(0, 34.8, 85)).not.toContain('0 🍪')
  })
})
