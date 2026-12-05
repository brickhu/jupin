import { describe, expect, it } from 'vitest'

import { completionRate, isEventKind } from './article-events'

describe('completionRate —— 完播率是事件比，不是估的', () => {
  it('播 10 次、播完 3 次 ⇒ 0.3', () => {
    expect(completionRate(10, 3)).toBe(0.3)
  })
  it('没播过 ⇒ null（不等于 0%："还没有人播"不是"没人播完"）', () => {
    expect(completionRate(0, 0)).toBeNull()
    expect(completionRate(-1, 0)).toBeNull()
  })
  it('播完次数超过播放次数（数据脏）⇒ 夹到 1', () => {
    expect(completionRate(3, 9)).toBe(1)
  })
  it('保留三位小数', () => {
    expect(completionRate(7, 1)).toBe(0.143)
  })
})

describe('isEventKind —— 只认这四种', () => {
  it('四种行为都认', () => {
    for (const k of ['play', 'complete', 'pause', 'skip']) expect(isEventKind(k)).toBe(true)
  })
  it('别的字符串 / 非字符串一律不认（脏数据不写库）', () => {
    expect(isEventKind('played')).toBe(false)
    expect(isEventKind('')).toBe(false)
    expect(isEventKind(null)).toBe(false)
    expect(isEventKind(1)).toBe(false)
  })
})
