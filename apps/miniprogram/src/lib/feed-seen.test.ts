import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let memory: Map<string, string>

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-02T00:00:00Z'))
  memory = new Map()
  vi.stubGlobal('wx', {
    getStorageSync: (key: string) => memory.get(key) ?? '',
    setStorageSync: (key: string, value: string) => memory.set(key, value),
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('首页本地最近浏览（feed-seen）', () => {
  it('recentSeenArticleIds 按最近一次看到的时间倒序，支持 limit', async () => {
    const mod = await import('./feed-seen')
    mod.markArticleSeen('a')
    vi.advanceTimersByTime(10)
    mod.markArticleSeen('b')
    vi.advanceTimersByTime(10)
    /** 重复看到 a 会刷新它的时间（不是只记首次） */
    mod.markArticleSeen('a')
    expect(mod.recentSeenArticleIds()).toEqual(['a', 'b'])
    expect(mod.recentSeenArticleIds(1)).toEqual(['a'])
    expect(mod.recentSeenArticleIds(0)).toEqual([])
    mod.flushSeen()
  })

  it('超过上限时按最近时间淘汰最旧的，而不是按首次写入顺序', async () => {
    const mod = await import('./feed-seen')
    mod.markArticleSeen('keep')
    for (let i = 0; i < 499; i++) {
      vi.advanceTimersByTime(1)
      mod.markArticleSeen('a' + i)
    }
    /** keep 是最早写入的，但在快满之前又看了一次 → 它的时间最新，不该被淘汰 */
    vi.advanceTimersByTime(1)
    mod.markArticleSeen('keep')
    vi.advanceTimersByTime(1)
    mod.markArticleSeen('a499')
    const ids = mod.seenArticleIds()
    expect(ids['keep']).toBe(true)
    expect(ids['a499']).toBe(true)
    expect(ids['a0']).toBeUndefined()
    expect(mod.recentSeenArticleIds(1)).toEqual(['a499'])
    mod.flushSeen()
  })
})
