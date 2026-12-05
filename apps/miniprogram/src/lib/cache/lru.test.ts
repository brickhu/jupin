import { describe, expect, it } from 'vitest'

import { LruCache } from './lru'

describe('LruCache —— 上限与淘汰只有这一份规则', () => {
  it('超过上限丢最久没用的', () => {
    const c = new LruCache<string, number>({ max: 3 })
    c.set('a', 1)
    c.set('b', 2)
    c.set('c', 3)
    c.set('d', 4)
    expect(c.size).toBe(3)
    expect(c.get('a')).toBeUndefined()
    expect(c.get('d')).toBe(4)
  })

  it('命中会刷新"最近使用"（所以往回滑的句子不会被淘汰）', () => {
    const c = new LruCache<string, number>({ max: 2 })
    c.set('a', 1)
    c.set('b', 2)
    c.get('a') // 刷新 a
    c.set('c', 3)
    expect(c.get('a')).toBe(1)
    expect(c.get('b')).toBeUndefined()
  })

  it('TTL 过期后拿不到，且会被清掉', () => {
    const c = new LruCache<string, number>({ max: 10, ttlMs: 1 })
    c.set('a', 1)
    const t0 = Date.now()
    while (Date.now() - t0 < 5) {
      /* 等过期 */
    }
    expect(c.get('a')).toBeUndefined()
    expect(c.size).toBe(0)
  })

  it('max 至少为 1（穿 0 / 负数不会死循环）', () => {
    const c = new LruCache<string, number>({ max: 0 })
    c.set('a', 1)
    expect(c.size).toBe(1)
  })
})
