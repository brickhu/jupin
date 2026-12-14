import { describe, expect, it } from 'vitest'

import { env } from '../env'
import type { ObjectStorage } from '../storage'
import {
  acquireDictAudio,
  acquireDictAudioRefs,
  dictAudioKeyOf,
  dictAudioRefOfKey,
} from './dict-audio'

/**
 * 词典发音静态存储的纯逻辑：
 *   · key 稳定、按口音区分（同一个词永远同一个对象）；
 *   · 本机引用是 `/media/dict-audio/<file>`；云端是 `cloud://`；
 *   · 已有对象不重拉；没有才拉、写一次。
 *
 * ⚠️ 不在单测里打有道 / 不写真存储：`storage` / `fetcher` 都是注入的。
 */

function fakeStorage(initial: Record<string, Uint8Array> = {}) {
  const map = new Map(Object.entries(initial))
  const puts: string[] = []
  const storage: ObjectStorage = {
    name: 'fake',
    async get(key) {
      const v = map.get(key)
      if (!v) throw new Error('NoSuchKey')
      return v
    },
    async put(key, data) {
      puts.push(key)
      map.set(key, data)
    },
    async exists(key) {
      return map.has(key)
    },
    async remove(key) {
      map.delete(key)
    },
  }
  return { storage, puts, map }
}

function audioFetcher(bytes = new Uint8Array([1, 2, 3])) {
  const urls: string[] = []
  const fetcher = (async (url: string) => {
    urls.push(String(url))
    return new Response(bytes, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    })
  }) as unknown as typeof fetch
  return { fetcher, urls }
}

describe('dictAudioKeyOf —— 稳定的对象 key', () => {
  it('同一个词 + 同一个口音永远同一个 key', () => {
    expect(dictAudioKeyOf('opportunity', 'us')).toBe(dictAudioKeyOf('opportunity', 'us'))
  })

  it('英美是两个对象', () => {
    expect(dictAudioKeyOf('opportunity', 'us')).not.toBe(dictAudioKeyOf('opportunity', 'uk'))
  })

  it('key 形如 dict-audio/<24 位 hex>.mp3（媒体路由按这个形状挡）', () => {
    expect(dictAudioKeyOf('opportunity', 'us')).toMatch(/^dict-audio\/[0-9a-f]{24}\.mp3$/)
  })
})

describe('dictAudioRefOfKey —— 按 STORAGE 翻译成可播引用', () => {
  const saved = env.STORAGE

  it('本机 → /media/dict-audio/<file>（http）', () => {
    env.STORAGE = 'local'
    const key = dictAudioKeyOf('opportunity', 'us')
    expect(dictAudioRefOfKey(key)).toEqual({
      full: '/media/dict-audio/' + key.split('/').pop(),
      kind: 'http',
    })
    env.STORAGE = saved
  })

  it('null / 空 key → null', () => {
    expect(dictAudioRefOfKey(null)).toBeNull()
    expect(dictAudioRefOfKey('')).toBeNull()
  })
})

describe('acquireDictAudio —— 有就复用，没有才拉一次', () => {
  it('已有对象：不发外网、不重写', async () => {
    const key = dictAudioKeyOf('opportunity', 'us')
    const store = fakeStorage({ [key]: new Uint8Array([9]) })
    const net = audioFetcher()
    const got = await acquireDictAudio('opportunity', 'us', {
      storage: store.storage,
      fetcher: net.fetcher,
    })
    expect(got).toBe(key)
    expect(net.urls).toEqual([])
    expect(store.puts).toEqual([])
  })

  it('没有对象：拉有道 → 写一次 → 返回 key', async () => {
    const store = fakeStorage()
    const net = audioFetcher()
    const got = await acquireDictAudio('opportunity', 'us', {
      storage: store.storage,
      fetcher: net.fetcher,
    })
    expect(got).toBe(dictAudioKeyOf('opportunity', 'us'))
    expect(net.urls[0]).toContain('dictvoice')
    expect(net.urls[0]).toContain('type=1')
    expect(store.puts).toEqual([got])
  })

  it('英音用 type=2', async () => {
    const store = fakeStorage()
    const net = audioFetcher()
    await acquireDictAudio('opportunity', 'uk', {
      storage: store.storage,
      fetcher: net.fetcher,
    })
    expect(net.urls[0]).toContain('type=2')
  })

  it('有道返回不是音频 → null，不写存储', async () => {
    const store = fakeStorage()
    const fetcher = (async () =>
      new Response('not audio', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as unknown as typeof fetch
    const got = await acquireDictAudio('opportunity', 'us', {
      storage: store.storage,
      fetcher,
    })
    expect(got).toBeNull()
    expect(store.puts).toEqual([])
  })
})

describe('acquireDictAudioRefs —— 缺哪个补哪个', () => {
  it('已有 us、缺 uk：只拉 uk，refs 两个都有', async () => {
    const usKey = dictAudioKeyOf('opportunity', 'us')
    const store = fakeStorage({ [usKey]: new Uint8Array([1]) })
    const net = audioFetcher()
    const out = await acquireDictAudioRefs(
      'opportunity',
      { us: usKey, uk: null },
      { storage: store.storage, fetcher: net.fetcher },
    )
    expect(out.keys.us).toBe(usKey)
    expect(out.keys.uk).toBe(dictAudioKeyOf('opportunity', 'uk'))
    expect(net.urls).toHaveLength(1)
    expect(net.urls[0]).toContain('type=2')
    expect(out.changed).toBe(true)
    expect(out.refs.us).not.toBeNull()
    expect(out.refs.uk).not.toBeNull()
  })

  it('两个都有：不发外网、changed=false', async () => {
    const us = dictAudioKeyOf('opportunity', 'us')
    const uk = dictAudioKeyOf('opportunity', 'uk')
    const store = fakeStorage({ [us]: new Uint8Array([1]), [uk]: new Uint8Array([2]) })
    const net = audioFetcher()
    const out = await acquireDictAudioRefs(
      'opportunity',
      { us, uk },
      { storage: store.storage, fetcher: net.fetcher },
    )
    expect(out.changed).toBe(false)
    expect(net.urls).toEqual([])
  })
})
