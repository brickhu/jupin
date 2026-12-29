import { describe, expect, it } from 'vitest'

import { FixedWindowRateLimiter, resolveClientAddress } from './rate-limit'
import { TtlCache } from './ttl-cache'

describe('FixedWindowRateLimiter', () => {
  it('按 key 隔离，窗口内超过 limit 后拒绝并给 retryAfterSec', () => {
    const limiter = new FixedWindowRateLimiter(2, 60_000)
    expect(limiter.consume('a', 1_000)).toMatchObject({ allowed: true, remaining: 1 })
    expect(limiter.consume('a', 2_000)).toMatchObject({ allowed: true, remaining: 0 })
    expect(limiter.consume('a', 3_000)).toMatchObject({ allowed: false, remaining: 0, retryAfterSec: 58 })
    expect(limiter.consume('b', 3_000)).toMatchObject({ allowed: true, remaining: 1 })
  })

  it('窗口到期重置；不同窗口不会累计', () => {
    const limiter = new FixedWindowRateLimiter(1, 10_000)
    expect(limiter.consume('a', 0).allowed).toBe(true)
    expect(limiter.consume('a', 9_999).allowed).toBe(false)
    expect(limiter.consume('a', 10_000).allowed).toBe(true)
  })

  it('key 数达到上限会清过期桶并淘汰最旧桶，内存不会无限增长', () => {
    const limiter = new FixedWindowRateLimiter(1, 1_000, 2)
    limiter.consume('a', 0)
    limiter.consume('b', 0)
    limiter.consume('c', 0)
    // a 是最旧的桶，被淘汰；下次 a 相当于新窗口
    expect(limiter.consume('a', 1).allowed).toBe(true)
    expect(limiter.consume('c', 1).allowed).toBe(false)
  })
})

describe('resolveClientAddress', () => {
  it('公网直连不信任客户端可伪造的 X-Forwarded-For', () => {
    expect(resolveClientAddress('8.8.8.8', '1.2.3.4')).toBe('8.8.8.8')
  })

  it('直连是私网/本机（反代）时采用 XFF 第一个地址', () => {
    expect(resolveClientAddress('::ffff:127.0.0.1', '203.0.113.9, 10.0.0.2')).toBe('203.0.113.9')
    expect(resolveClientAddress('10.0.0.1', '2001:db8::1')).toBe('2001:db8::1')
  })

  it('没有可用地址时回落 unknown', () => {
    expect(resolveClientAddress('', '')).toBe('unknown')
    expect(resolveClientAddress('', '198.51.100.2')).toBe('198.51.100.2')
  })
})

describe('TtlCache', () => {
  it('读取时惰性过期，并在 TTL 内命中', () => {
    const cache = new TtlCache<string, boolean>(5_000, 10)
    cache.set('x', true, 100)
    expect(cache.get('x', 5_099)).toBe(true)
    expect(cache.get('x', 5_100)).toBeUndefined()
    expect(cache.size).toBe(0)
  })

  it('达到 maxEntries 时淘汰最旧条目，不会无限增长', () => {
    const cache = new TtlCache<string, boolean>(1_000, 2)
    cache.set('a', true, 0)
    cache.set('b', true, 0)
    cache.set('c', true, 0)
    expect(cache.size).toBe(2)
    expect(cache.get('a', 100)).toBeUndefined()
    expect(cache.get('b', 100)).toBe(true)
    expect(cache.get('c', 100)).toBe(true)
  })
})
