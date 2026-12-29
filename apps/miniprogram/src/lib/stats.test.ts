import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 「**我刚收藏 / 取消收藏** ⇒ 收藏总量跟着动」的单测。
 *
 * ⚠️⚠️ 为什么值得写：这一格最容易犯的错是**把"没拉到"当成 0**。
 *    用户点了一下星，界面顺手把收藏数写成 1 —— 而那可能是"我们根本没问到服务端"。
 *    所以下面每一条都在盯「什么情况下允许往 store 里写数」。
 */

const memory = new Map<string, unknown>()
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
})

const fetchFavoriteCounts = vi.fn()
const fetchArticleStats = vi.fn()
const fetchFolloweeReaders = vi.fn()
vi.mock('./api/client', () => ({
  fetchFavoriteCounts: (ids: string[]) => fetchFavoriteCounts(ids),
  fetchArticleStats: (ids: string[]) => fetchArticleStats(ids),
  fetchFolloweeReaders: (ids: string[]) => fetchFolloweeReaders(ids),
}))

let store: typeof import('./store')
let stats: typeof import('./stats')

beforeAll(async () => {
  store = await import('./store')
  stats = await import('./stats')
})

beforeEach(() => {
  vi.clearAllMocks()
})

/** 造一个"已经拉到过"的收藏数（store 是唯一真源，所以直接写 store 就是造场景） */
const known = (articleId: string, n: number) => store.applyFavoriteCounts([{ articleId, favoriteCount: n }])

describe('noteMyFavoriteToggle —— 收藏总量跟着我的动作走', () => {
  it('⭐ 已经知道当前值：收藏 +1、取消 -1，且**不发请求**', () => {
    known('a1', 12)
    stats.noteMyFavoriteToggle('a1', true)
    expect(store.getFavoriteCount('a1')).toBe(13)
    stats.noteMyFavoriteToggle('a1', false)
    expect(store.getFavoriteCount('a1')).toBe(12)
    expect(fetchFavoriteCounts).not.toHaveBeenCalled()
  })

  it('⚠️ 本地减到 0 就停住（不下穿负数）', () => {
    known('a2', 0)
    stats.noteMyFavoriteToggle('a2', false)
    expect(store.getFavoriteCount('a2')).toBe(0)
  })

  it('⭐⭐ 还不知道当前值：**绝不猜**，改为去问服务端', async () => {
    fetchFavoriteCounts.mockResolvedValue({ items: [{ articleId: 'a3', favoriteCount: 7 }] })
    stats.noteMyFavoriteToggle('a3', true)
    // 同步返回时**不许**有任何本地数字
    expect(store.getFavoriteCount('a3')).toBeNull()
    await vi.waitFor(() => expect(fetchFavoriteCounts).toHaveBeenCalledWith(['a3']))
    await vi.waitFor(() => expect(store.getFavoriteCount('a3')).toBe(7))
  })

  it('⭐⭐ 那一问失败 ⇒ 保持"未知"，不许退化成 0', async () => {
    fetchFavoriteCounts.mockRejectedValue(new Error('offline'))
    stats.noteMyFavoriteToggle('a4', true)
    await vi.waitFor(() => expect(fetchFavoriteCounts).toHaveBeenCalled())
    expect(store.getFavoriteCount('a4')).toBeNull()
  })

  it('空 articleId 直接忽略（页面数据还没就绪时会被调到）', () => {
    stats.noteMyFavoriteToggle('', true)
    expect(fetchFavoriteCounts).not.toHaveBeenCalled()
  })
})

describe('ensureStats —— 在飞等待与同 tick 批量合并', () => {
  const statsItem = (articleId: string) => ({
    articleId,
    participantCount: 3,
    topScore: 90,
    lowestScore: 70,
  })

  it('同一 id 并发调用共享一趟请求，且要等真实结果回来才返回', async () => {
    let resolve!: (v: { items: unknown[] }) => void
    fetchArticleStats.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const p1 = stats.ensureArticleStats(['flight-a'])
    const p2 = stats.ensureArticleStats(['flight-a'])
    await Promise.resolve()
    expect(fetchArticleStats).toHaveBeenCalledTimes(1)
    expect(fetchArticleStats).toHaveBeenCalledWith(['flight-a'])

    let secondDone = false
    void p2.then(() => {
      secondDone = true
    })
    await Promise.resolve()
    expect(secondDone, '在飞请求没回来时第二个调用不能提前当作成功').toBe(false)

    resolve({ items: [statsItem('flight-a')] })
    await expect(Promise.all([p1, p2])).resolves.toEqual([true, true])
    expect(store.getArticleStats('flight-a')?.participantCount).toBe(3)
  })

  it('同一 tick 的不同 id 合并成一次批量请求，返回各自的真实成败', async () => {
    fetchArticleStats.mockResolvedValue({
      items: [statsItem('batch-a'), statsItem('batch-b')],
    })
    const [a, b] = await Promise.all([
      stats.ensureArticleStats(['batch-a']),
      stats.ensureArticleStats(['batch-b', 'batch-a']),
    ])
    expect(a).toBe(true)
    expect(b).toBe(true)
    expect(fetchArticleStats).toHaveBeenCalledTimes(1)
    expect(fetchArticleStats.mock.calls[0]?.[0]?.slice().sort()).toEqual(['batch-a', 'batch-b'])
  })

  it('请求失败时所有等待者都得到 false，store 保留旧值而不是写 0', async () => {
    store.applyArticleStats([statsItem('failed-a')])
    fetchArticleStats.mockRejectedValue(new Error('offline'))
    const p1 = stats.ensureArticleStats(['failed-a'])
    const p2 = stats.ensureArticleStats(['failed-a'])
    await expect(Promise.all([p1, p2])).resolves.toEqual([false, false])
    expect(store.getArticleStats('failed-a')?.participantCount).toBe(3)
  })

  it('超过单次 100 个 id 时分批，不让服务端收到超限批量', async () => {
    const many = Array.from({ length: 101 }, (_, i) => 'chunk-' + i)
    fetchArticleStats.mockResolvedValue({ items: [] })
    await expect(stats.ensureArticleStats(many)).resolves.toBe(true)
    await vi.waitFor(() => expect(fetchArticleStats).toHaveBeenCalledTimes(2))
    expect(fetchArticleStats.mock.calls.map((c) => c[0]?.length)).toEqual([100, 1])
  })

  it('三块统计各自成败；参与统计失败不影响收藏数写入', async () => {
    store.applyFavoriteCounts([{ articleId: 'mix-a', favoriteCount: 8 }])
    fetchArticleStats.mockRejectedValue(new Error('stats down'))
    fetchFavoriteCounts.mockResolvedValue({ items: [{ articleId: 'mix-a', favoriteCount: 9 }] })
    const result = await stats.ensureStats(['mix-a'])
    expect(result).toEqual({ participation: false, favorite: true, followeeNames: true })
    expect(store.getFavoriteCount('mix-a')).toBe(9)
  })

  it('成功拉到后记录“刚刚拉过”的回执，超过复用窗口失效；失败不写回执', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    fetchArticleStats.mockResolvedValue({ items: [statsItem('fresh-a')] })
    fetchFavoriteCounts.mockResolvedValue({ items: [{ articleId: 'fresh-a', favoriteCount: 4 }] })
    await stats.ensureStats(['fresh-a'])
    expect(stats.statsFreshnessOf('fresh-a')).toEqual({
      participation: true,
      favorite: true,
      followeeNames: false,
    })

    now.mockReturnValue(105_000)
    expect(stats.statsFreshnessOf('fresh-a').participation).toBe(true)
    now.mockReturnValue(105_001)
    expect(stats.statsFreshnessOf('fresh-a').participation).toBe(false)

    fetchArticleStats.mockRejectedValue(new Error('offline'))
    await stats.ensureArticleStats(['fresh-failed'])
    expect(stats.statsFreshnessOf('fresh-failed').participation).toBe(false)
    now.mockRestore()
  })
})
