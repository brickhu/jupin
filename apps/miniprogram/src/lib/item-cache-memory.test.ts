import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const META_KEY = 'jushuo.item.meta.v12'

let storage: Map<string, unknown>
let gets = 0
let sets = 0
let me: typeof import('./store')
let cache: typeof import('./item-cache')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-29T12:00:00.000Z'))
  storage = new Map()
  gets = 0
  sets = 0
  vi.stubGlobal('wx', {
    getStorageSync: (k: string) => {
      gets += 1
      const v = storage.get(k)
      return v === undefined ? '' : JSON.parse(JSON.stringify(v))
    },
    setStorageSync: (k: string, v: unknown) => {
      sets += 1
      storage.set(k, JSON.parse(JSON.stringify(v)))
    },
    removeStorageSync: (k: string) => {
      storage.delete(k)
    },
  })
  vi.resetModules()
  me = await import('./store')
  cache = await import('./item-cache')
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const detail = (id: string) => ({ id, text: 'Hello', words: [] }) as never
const stats = (articleId: string) =>
  ({ articleId, participantCount: 2, topScore: 90, lowestScore: 70 }) as never
const record = (score: number) => ({ articleId: 'p1', bestScore: score }) as never

describe('item-cache 内存镜像与合并落盘', () => {
  it('读取不再逐次读 storage；连续写入只在 300ms 后合并写一次', () => {
    cache.writeMeta(detail('m1'))
    expect(gets).toBe(1)
    expect(sets).toBe(0)

    cache.readMeta('m1')
    cache.readMeta('m1')
    expect(gets, '内存命中不该再解析 storage').toBe(1)

    cache.writeMeta(detail('m2'))
    cache.writeMeta(detail('m3'))
    expect(sets).toBe(0)
    vi.advanceTimersByTime(300)
    expect(sets).toBe(1)
    expect(Object.keys(storage.get(META_KEY) as object).sort()).toEqual(['m1', 'm2', 'm3'])
  })

  it('flush 后模拟重启能读回 meta/stats/参与记录，且参与记录仍按 uid 隔离', async () => {
    cache.writeMeta(detail('persist-a'))
    cache.writeStats('persist-a', stats('persist-a'), 5)
    me.applyProfile({ id: 7 } as never)
    cache.writeParticipation('persist-a', record(88))
    cache.flushItemCache()

    vi.resetModules()
    const freshMe = await import('./store')
    const freshCache = await import('./item-cache')
    freshMe.applyProfile({ id: 7 } as never)
    expect(freshCache.readMeta('persist-a')?.text).toBe('Hello')
    expect(freshCache.readStats('persist-a')?.fav).toBe(5)
    expect(freshCache.readParticipation('persist-a')?.bestScore).toBe(88)

    freshMe.applyProfile({ id: 8 } as never)
    expect(freshCache.readParticipation('persist-a')).toBeUndefined()
  })

  it('读取发现过期只删内存并标脏，flush 后的落盘表不再含过期项', () => {
    cache.writeMeta(detail('expired-a'))
    cache.flushItemCache()
    vi.setSystemTime(new Date('2027-02-01T12:00:00.000Z'))
    expect(cache.readMeta('expired-a')).toBeNull()
    cache.flushItemCache()
    expect(storage.get(META_KEY)).toEqual({})
  })

  it('超过上限时按写入时间淘汰最老的条目', () => {
    const base = new Date('2026-12-29T12:00:00.000Z').getTime()
    for (let i = 0; i < 61; i++) {
      vi.setSystemTime(base + i)
      cache.writeMeta(detail('limit-' + i))
    }
    cache.flushItemCache()
    const stored = storage.get(META_KEY) as Record<string, unknown>
    expect(Object.keys(stored)).toHaveLength(60)
    expect(stored['limit-0']).toBeUndefined()
    expect(stored['limit-60']).toBeDefined()
  })

  it('清空缓存会同时丢掉内存与待落盘脏数据，不会被稍后的 flush 写回来', () => {
    cache.writeMeta(detail('clear-a'))
    cache.clearAllMeta()
    cache.flushItemCache()
    expect(cache.readMeta('clear-a')).toBeNull()
    expect(storage.has(META_KEY)).toBe(false)

    me.applyProfile({ id: 1 } as never)
    cache.writeParticipation('clear-a', record(70))
    cache.flushItemCache()
    cache.invalidateParticipation('clear-a')
    cache.flushItemCache()
    expect(cache.readParticipation('clear-a')).toBeUndefined()
    expect(cache.readMeta('clear-a')).toBeNull()
  })

  it('invalidateParticipation 同步清除 store 中 loaded=null，避免下次 ensure 跳过服务端', () => {
    me.applyProfile({ id: 1 } as never)
    me.applyParticipation('stale-a', null)
    expect(me.participationOf('stale-a').loaded).toBe(true)
    cache.invalidateParticipation('stale-a')
    expect(me.participationOf('stale-a').loaded).toBe(false)
    expect(cache.readParticipation('stale-a')).toBeUndefined()
  })

  it('app.onHide 会立即刷盘 item-cache', () => {
    const app = readFileSync(new URL('../app.ts', import.meta.url), 'utf-8')
    expect(app).toContain('onHide()')
    expect(app).toContain('flushItemCache()')
  })
})
