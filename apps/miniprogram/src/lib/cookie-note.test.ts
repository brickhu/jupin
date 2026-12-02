import { describe, expect, it } from 'vitest'
import { cookieNoteOf } from './cookie-note'

describe('cookieNoteOf —— 只报 +N，没有攻克线', () => {
  it('⭐ 拿到 ⇒ 只显示「+N 🍪」', () => {
    expect(cookieNoteOf(5)).toBe('，🍪 + 5')
  })

  it('⚠️ 没拿到 ⇒ 不渲染（屏幕上永远不出现「0 🍪」）', () => {
    expect(cookieNoteOf(0)).toBe('')
    expect(cookieNoteOf(-1)).toBe('')
  })
})
