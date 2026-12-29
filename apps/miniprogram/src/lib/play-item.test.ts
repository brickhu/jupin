import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const memory = new Map<string, unknown>()
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
})

const fetchArticleContent = vi.fn()
const ensureParticipation = vi.fn()
const ensureStats = vi.fn()
const ensureLocalAudio = vi.fn()
const ensureLocalCover = vi.fn()
const writeStats = vi.fn()

vi.mock('./content', () => ({
  fetchArticleContent: (id: string) => fetchArticleContent(id),
}))
vi.mock('./participation', () => ({
  ensureParticipation: (ids: string[]) => ensureParticipation(ids),
}))
vi.mock('./stats', () => ({
  ensureStats: (ids: string[], opts?: unknown) => ensureStats(ids, opts),
}))
vi.mock('./audio/standard', () => ({
  ensureLocalAudio: (src: unknown, kind: unknown) => ensureLocalAudio(src, kind),
  hasLocalAudio: () => false,
}))
vi.mock('./cover-cache', () => ({
  ensureLocalCover: (src: unknown) => ensureLocalCover(src),
}))
vi.mock('./item-cache', () => ({
  readMeta: () => null,
  writeMeta: vi.fn(),
  readParticipation: () => undefined,
  writeParticipation: vi.fn(),
  readStats: () => null,
  writeStats: (id: string, ps: unknown, fav: unknown) => writeStats(id, ps, fav),
}))

let store: typeof import('./store')
let playItem: typeof import('./play-item')

beforeAll(async () => {
  store = await import('./store')
  playItem = await import('./play-item')
})

beforeEach(() => {
  vi.clearAllMocks()
  store.reset()
  fetchArticleContent.mockResolvedValue({
    id: 'play-a',
    text: 'Hello',
    words: [],
  })
  ensureParticipation.mockResolvedValue(undefined)
  ensureStats.mockResolvedValue({
    participation: true,
    favorite: true,
    followeeNames: false,
  })
  ensureLocalAudio.mockResolvedValue('local-audio')
  ensureLocalCover.mockResolvedValue('')
})

describe('loadPlayItemInfo —— 单句加载编排', () => {
  it('详情还没回来就先发起参与与统计请求，不把它们排在详情/音频之后', async () => {
    let resolveDetail!: (v: unknown) => void
    fetchArticleContent.mockImplementation(
      () =>
        new Promise((r) => {
          resolveDetail = r
        }),
    )
    const promise = playItem.loadPlayItemInfo('play-a')
    expect(fetchArticleContent).toHaveBeenCalledWith('play-a')
    expect(ensureParticipation).toHaveBeenCalledWith(['play-a'])
    expect(ensureStats).toHaveBeenCalledWith(['play-a'], { withFolloweeNames: true })

    resolveDetail({ id: 'play-a', text: 'Hello', words: [] })
    const loaded = await promise
    expect(loaded.detail.id).toBe('play-a')
  })

  it('次要数据超过上限仍先返回，晚到的统计继续写 store 且可传不拉关注者点名', async () => {
    ensureStats.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            store.applyArticleStats([
              { articleId: 'play-late', participantCount: 2, topScore: 90, lowestScore: 70 },
            ])
            store.applyFavoriteCounts([{ articleId: 'play-late', favoriteCount: 3 }])
            resolve({ participation: true, favorite: true, followeeNames: false })
          }, 35)
        }),
    )
    fetchArticleContent.mockResolvedValue({ id: 'play-late', text: 'Late', words: [] })

    const loaded = await playItem.loadPlayItemInfo('play-late', {
      withFolloweeNames: false,
      secondaryTimeoutMs: 5,
    })
    expect(loaded.statsReady).toBe(false)
    expect(store.getArticleStats('play-late')).toBeNull()
    expect(ensureStats).toHaveBeenCalledWith(['play-late'], { withFolloweeNames: false })

    await vi.waitFor(() => expect(store.getArticleStats('play-late')?.participantCount).toBe(2))
    expect(store.getFavoriteCount('play-late')).toBe(3)
  })
})
