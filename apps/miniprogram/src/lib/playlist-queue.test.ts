import { beforeEach, describe, expect, it } from 'vitest'

import { loadQueue, saveQueue, newSeed } from './playlist-queue'

/**
 * ⭐ 队列快照的核心约定：**落盘存一段，恢复只取一小截**。
 * 全量恢复会让"新批次"被整段去重掉，落点越界后退回第一屏 —— 用户看到的就是
 * "每次打开都是同一句"（真实踩过）。
 */
const store: Record<string, unknown> = {}
;(globalThis as unknown as { wx: unknown }).wx = {
  getStorageSync: (k: string) => store[k] ?? '',
  setStorageSync: (k: string, v: unknown) => {
    store[k] = v
  },
}

const card = (id: string) => ({ articleId: id } as never)

describe('playlist-queue —— 快照的读与写', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
  })

  it('存整段（最多 40），恢复只取最后 5 条', () => {
    const cards = Array.from({ length: 12 }, (_, i) => card('a' + i))
    saveQueue({ cards, seed: 's1', cursor: 'c1' })
    const q = loadQueue()
    expect(q?.cards.map((c) => c.articleId)).toEqual(['a7', 'a8', 'a9', 'a10', 'a11'])
  })

  it('超过 24 小时不恢复（那批内容已经旧了）', () => {
    saveQueue({ cards: [card('x')], seed: 's', cursor: 'c' })
    const raw = store['jushuo.playlist.queue.v1'] as { at: number }
    raw.at = Date.now() - 25 * 60 * 60 * 1000
    expect(loadQueue()).toBeNull()
  })

  it('空快照 / 坏数据 ⇒ null（当作没有，不抛）', () => {
    expect(loadQueue()).toBeNull()
    store['jushuo.playlist.queue.v1'] = { cards: [], at: Date.now() }
    expect(loadQueue()).toBeNull()
  })

  it('newSeed 每次都不同（冷启动换一批的前提）', () => {
    const set = new Set(Array.from({ length: 20 }, () => newSeed()))
    expect(set.size).toBe(20)
  })
})
