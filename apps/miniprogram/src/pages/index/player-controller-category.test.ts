import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { PlayerControllerHost } from './player-controller'

const fetchPlaylist = vi.hoisted(() => vi.fn())

vi.mock('../../lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api/client')>()
  return {
    ...actual,
    fetchPlaylist: (q: unknown) => fetchPlaylist(q),
  }
})

const memory = new Map<string, unknown>()
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
  showToast: () => {},
  getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
  navigateTo: () => {},
})

let mod: typeof import('./player-controller')

beforeAll(async () => {
  mod = await import('./player-controller')
})

function makeHost() {
  const setData = vi.fn()
  const toast = vi.fn()
  const host = {
    setData,
    player: () => null,
    toast,
    showConfirmFlow: vi.fn(async () => {}),
    applyConfirmResult: vi.fn(),
  } satisfies PlayerControllerHost
  return { host, setData, toast }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('分类空结果回退全部推荐', () => {
  it('⭐ 分类没有句子 ⇒ toast「<分类>这个类别没有句子」并回到全部推荐', async () => {
    fetchPlaylist.mockReset()
    fetchPlaylist.mockImplementation(async (q: { seed?: string; tag?: string }) => ({
      items: [],
      seed: q.seed ?? 's',
      cursor: '',
      nextCursor: null,
      total: 0,
    }))
    const { host, setData, toast } = makeHost()
    const c = mod.createPlayerController(host)

    c.setCategory('扎心')
    await flush()

    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith('扎心这个类别没有句子')
    expect(fetchPlaylist).toHaveBeenCalledTimes(2)
    expect(fetchPlaylist.mock.calls[0]?.[0]).toMatchObject({ tag: '扎心' })
    expect(fetchPlaylist.mock.calls[1]?.[0]).not.toHaveProperty('tag')
    expect(
      setData.mock.calls.some(([patch]) => patch.category === '' && patch.navTitle === '句拼'),
    ).toBe(true)
    expect(
      setData.mock.calls.some(([patch]) => patch.feedError === '句库里还没有句子'),
    ).toBe(true)
  })
})
