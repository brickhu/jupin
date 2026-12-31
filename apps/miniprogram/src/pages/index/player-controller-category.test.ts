import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleCard, ArticleDetail } from '@jushuo/shared'

import type { PlayerControllerHost } from './player-controller'

const fetchPlaylist = vi.hoisted(() => vi.fn())
const loadPlayItemInfo = vi.hoisted(() => vi.fn())
const stop = vi.hoisted(() => vi.fn())
const stopAudio = vi.hoisted(() => vi.fn())
const showLoading = vi.hoisted(() => vi.fn())
const hideLoading = vi.hoisted(() => vi.fn())
const resetFeedPlayer = vi.hoisted(() => vi.fn())

vi.mock('../../lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api/client')>()
  return {
    ...actual,
    fetchPlaylist: (q: unknown) => fetchPlaylist(q),
    fetchArticleParticipations: vi.fn(async () => ({ items: [] })),
    reportArticleViews: vi.fn(async () => ({ recorded: 0 })),
  }
})

vi.mock('../../lib/play-item', () => ({
  loadPlayItemInfo: (...args: unknown[]) => loadPlayItemInfo(...args),
}))

vi.mock('../../lib/playback', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/playback')>()
  return {
    ...actual,
    stop: (...args: unknown[]) => stop(...args),
    stopAudio: (...args: unknown[]) => stopAudio(...args),
  }
})

vi.mock('../../lib/participation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/participation')>()
  return {
    ...actual,
    ensureParticipation: vi.fn(async () => {}),
    refreshParticipation: vi.fn(async () => {}),
    refreshParticipationAuthoritative: vi.fn(async () => {}),
  }
})

vi.mock('../../lib/stats', () => ({
  ensureFavoriteCounts: vi.fn(async () => true),
  ensureFolloweeNames: vi.fn(async () => true),
  ensureStats: vi.fn(async () => ({ participation: true, favorite: true, followeeNames: true })),
  statsFreshnessOf: vi.fn(() => ({ participation: true, favorite: true, followeeNames: true })),
}))

const memory = new Map<string, unknown>()
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
  showToast: () => {},
  showLoading,
  hideLoading,
  getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
  navigateTo: () => {},
})

let mod: typeof import('./player-controller')

beforeAll(async () => {
  mod = await import('./player-controller')
})

beforeEach(() => {
  fetchPlaylist.mockReset()
  loadPlayItemInfo.mockReset()
  stop.mockClear()
  stopAudio.mockClear()
  showLoading.mockClear()
  hideLoading.mockClear()
  resetFeedPlayer.mockClear()
})

function makeHost() {
  const setData = vi.fn()
  const toast = vi.fn()
  const host = {
    setData,
    player: () => ({ resetFeed: resetFeedPlayer }),
    toast,
    showConfirmFlow: vi.fn(async () => {}),
    applyConfirmResult: vi.fn(),
  } satisfies PlayerControllerHost
  return { host, setData, toast }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function cardOf(id: string): ArticleCard {
  return {
    articleId: id,
    text: 'Hello world.',
    author: null,
    translation: '你好',
    lang: 'en',
    difficulty: null,
    tags: [],
    audio: null,
    theme: null,
  }
}

function pageOf(items: ArticleCard[], seed = 's') {
  return { items, seed, cursor: '', nextCursor: null, total: items.length }
}

function loadedOf(id: string) {
  const detail = {
    id,
    text: 'Hello world.',
    translation: '你好',
    author: null,
    lang: 'en',
    difficulty: null,
    tags: [],
    theme: null,
    audio: null,
    words: [],
    links: [],
    challenge: null,
  } as unknown as ArticleDetail
  return {
    detail,
    audioSrc: null,
    coverSrc: '',
    participationReady: true,
    statsReady: true,
  }
}

describe('分类切换的两段 loading 与空结果', () => {
  it('列表阶段 wx.showLoading 保留旧句；列表非空后才切到新分类并把句子锁在 loading', async () => {
    const { host, setData, toast } = makeHost()
    const c = mod.createPlayerController(host)
    const detailA = deferred<ReturnType<typeof loadedOf>>()
    const detailB = deferred<ReturnType<typeof loadedOf>>()
    const listB = deferred<ReturnType<typeof pageOf>>()
    loadPlayItemInfo.mockReturnValueOnce(detailA.promise).mockReturnValueOnce(detailB.promise)
    fetchPlaylist.mockImplementation((q: { tag?: string; seed: string }) => {
      if (q.tag === 'A类') return Promise.resolve(pageOf([cardOf('a1')], q.seed))
      if (q.tag === 'B类') return listB.promise
      throw new Error('unexpected tag: ' + String(q.tag))
    })

    c.setCategory('A类')
    expect(showLoading).toHaveBeenCalledTimes(1)
    expect(showLoading).toHaveBeenCalledWith({ title: '加载中', mask: true })
    await flush()
    /** 列表已经回来了，但句子详情还没回来 ⇒ 句子 loading */
    expect(c.currentState()).toBe('loading')
    expect(c.currentArticleId()).toBe('a1')
    expect(resetFeedPlayer).toHaveBeenCalledTimes(1)
    expect(hideLoading).toHaveBeenCalledTimes(1)
    detailA.resolve(loadedOf('a1'))
    await flush()
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('a1')

    /** 第二次切换：列表加载中，旧分类 / 旧句原样保留，被 wx.showLoading 盖住 */
    c.setCategory('B类')
    expect(showLoading).toHaveBeenCalledTimes(2)
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('a1')
    expect(resetFeedPlayer).toHaveBeenCalledTimes(1)
    expect(hideLoading).toHaveBeenCalledTimes(1)
    expect(setData.mock.calls.some(([patch]) => patch.category === 'B类')).toBe(false)

    /** 列表 B 非空回来：提交分类、标题同步，句子容器立即回卷为 loading */
    listB.resolve(pageOf([cardOf('b1')], 'B'))
    await flush()
    expect(hideLoading).toHaveBeenCalledTimes(2)
    expect(c.currentState()).toBe('loading')
    expect(c.currentArticleId()).toBe('b1')
    expect(resetFeedPlayer).toHaveBeenCalledTimes(2)
    expect(stop).toHaveBeenCalled()
    expect(stopAudio).toHaveBeenCalled()
    expect(
      setData.mock.calls.some(([patch]) => patch.category === 'B类' && patch.navTitle === 'B类'),
    ).toBe(true)
    expect(loadPlayItemInfo).toHaveBeenCalledWith('b1')
    detailB.resolve(loadedOf('b1'))
    await flush()
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('b1')
    expect(toast).not.toHaveBeenCalled()
  })

  it('列表 0 条：toast 并保留旧分类 / 标题 / 旧列表 / 旧句，不回退全部也不发第二次请求', async () => {
    const { host, setData, toast } = makeHost()
    const c = mod.createPlayerController(host)
    const detailA = deferred<ReturnType<typeof loadedOf>>()
    loadPlayItemInfo.mockReturnValueOnce(detailA.promise)
    const calls: Array<{ tag?: string; seed: string }> = []
    fetchPlaylist.mockImplementation((q: { tag?: string; seed: string }) => {
      calls.push(q)
      if (q.tag === 'A类') return Promise.resolve(pageOf([cardOf('a1')], q.seed))
      if (q.tag === '扎心') return Promise.resolve(pageOf([], q.seed))
      throw new Error('unexpected tag: ' + String(q.tag))
    })

    c.setCategory('A类')
    await flush()
    detailA.resolve(loadedOf('a1'))
    await flush()
    expect(c.currentState()).toBe('browsing')
    const resetCalls = resetFeedPlayer.mock.calls.length
    const setDataCalls = setData.mock.calls.length

    c.setCategory('扎心')
    await flush()

    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith('扎心这个类别没有句子')
    expect(showLoading).toHaveBeenCalledTimes(2)
    expect(hideLoading).toHaveBeenCalledTimes(2)
    expect(calls).toHaveLength(2)
    expect(calls[1]?.tag).toBe('扎心')
    expect(calls.some((q) => !q.tag)).toBe(false)
    expect(resetFeedPlayer.mock.calls.length).toBe(resetCalls)
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('a1')
    const after = setData.mock.calls.slice(setDataCalls).map(([patch]) => patch)
    expect(after.some((patch) => patch.category === '扎心' || patch.navTitle === '扎心')).toBe(false)
  })

  it('列表请求失败：隐藏 loading、toast 并保留旧列表', async () => {
    const { host, setData, toast } = makeHost()
    const c = mod.createPlayerController(host)
    const detailA = deferred<ReturnType<typeof loadedOf>>()
    loadPlayItemInfo.mockReturnValueOnce(detailA.promise)
    const calls: Array<{ tag?: string; seed: string }> = []
    fetchPlaylist.mockImplementation((q: { tag?: string; seed: string }) => {
      calls.push(q)
      if (q.tag === 'A类') return Promise.resolve(pageOf([cardOf('a1')], q.seed))
      if (q.tag === 'B类') return Promise.reject(new Error('网络断了'))
      throw new Error('unexpected tag: ' + String(q.tag))
    })

    c.setCategory('A类')
    await flush()
    detailA.resolve(loadedOf('a1'))
    await flush()
    const resetCalls = resetFeedPlayer.mock.calls.length

    c.setCategory('B类')
    await flush()

    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith('网络断了')
    expect(showLoading).toHaveBeenCalledTimes(2)
    expect(hideLoading).toHaveBeenCalledTimes(2)
    expect(calls).toHaveLength(2)
    expect(resetFeedPlayer.mock.calls.length).toBe(resetCalls)
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('a1')
    expect(setData.mock.calls.some(([patch]) => patch.category === 'B类')).toBe(false)
  })

  it('连续切换分类只认最后一次列表回包', async () => {
    const { host, toast } = makeHost()
    const c = mod.createPlayerController(host)
    const detailA = deferred<ReturnType<typeof loadedOf>>()
    const detailC = deferred<ReturnType<typeof loadedOf>>()
    const listB = deferred<ReturnType<typeof pageOf>>()
    const listC = deferred<ReturnType<typeof pageOf>>()
    loadPlayItemInfo.mockReturnValueOnce(detailA.promise).mockReturnValueOnce(detailC.promise)
    fetchPlaylist.mockImplementation((q: { tag?: string; seed: string }) => {
      if (q.tag === 'A类') return Promise.resolve(pageOf([cardOf('a1')], q.seed))
      if (q.tag === 'B类') return listB.promise
      if (q.tag === 'C类') return listC.promise
      throw new Error('unexpected tag: ' + String(q.tag))
    })

    c.setCategory('A类')
    await flush()
    detailA.resolve(loadedOf('a1'))
    await flush()

    c.setCategory('B类')
    c.setCategory('C类')
    expect(showLoading).toHaveBeenCalledTimes(3)
    expect(hideLoading).toHaveBeenCalledTimes(1)

    listB.resolve(pageOf([cardOf('b1')], 'B'))
    await flush()
    /** B 的回包已过期：不得改分类 / 不得隐藏 C 的 loading */
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('a1')
    expect(hideLoading).toHaveBeenCalledTimes(1)

    listC.resolve(pageOf([cardOf('c1')], 'C'))
    await flush()
    expect(hideLoading).toHaveBeenCalledTimes(2)
    expect(c.currentState()).toBe('loading')
    expect(c.currentArticleId()).toBe('c1')
    detailC.resolve(loadedOf('c1'))
    await flush()
    expect(c.currentState()).toBe('browsing')
    expect(c.currentArticleId()).toBe('c1')
    expect(toast).not.toHaveBeenCalled()
  })
})
