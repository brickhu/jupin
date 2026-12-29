import { randomBytes } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ObjectStorage } from '../storage'

/**
 * 词典负缓存 / 上游失败恢复 / 并发单飞的真实 MySQL 回归（默认跳过）。
 * 运行：RUN_DB_INTEGRATION=1 pnpm --filter @jushuo/server exec vitest run src/services/dict-cache.integration.test.ts
 * 只写随机生成的 `zbneg…` 测试词条，结束按词精确删除；音频用注入 storage 避免任何网络 / 磁盘副作用。
 */
const RUN = process.env.RUN_DB_INTEGRATION === '1'

describe.skipIf(!RUN)('dict 负缓存与单飞 · 真实数据库回归', () => {
  let db: typeof import('../db/index').db
  let schema: typeof import('../db/schema')
  let lookupDictEntry: typeof import('./dict').lookupDictEntry
  let negativeTtlMs: number
  const words: string[] = []
  const audio = {
    storage: {
      exists: async () => true,
      put: async () => {},
    } as unknown as ObjectStorage,
  }

  function newWord(tag: string): string {
    const tail = Array.from(randomBytes(6)).map((b) => String.fromCharCode(97 + (b % 26))).join('')
    const word = ('zb' + tag + tail).toLowerCase()
    words.push(word)
    return word
  }

  function validJson(word: string) {
    return {
      ec: {
        word: [
          {
            'return-phrase': word,
            trs: [{ tr: [{ l: { i: ['n. a test meaning'] } }] }],
          },
        ],
      },
      simple: { word: [{ 'return-phrase': word }] },
    }
  }

  beforeAll(async () => {
    db = (await import('../db/index')).db
    schema = await import('../db/schema')
    const dict = await import('./dict')
    lookupDictEntry = dict.lookupDictEntry
    negativeTtlMs = dict.DICT_NEGATIVE_TTL_MS
  })

  afterAll(async () => {
    if (words.length > 0) await db.delete(schema.dictEntries).where(inArray(schema.dictEntries.word, words))
    const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
    await client?.end?.()
  })

  it('确认查不到后 5 分钟负缓存；TTL 到后重新查上游并恢复正常；正缓存不再打上游', async () => {
    const word = newWord('neg')
    let now = 1_000_000
    let calls = 0
    const miss = async () => {
      calls++
      return { meta: {} }
    }
    const hit = async () => {
      calls++
      return validJson(word)
    }

    expect(await lookupDictEntry(word, { fetcher: miss, now: () => now, audio })).toBeNull()
    expect(calls).toBe(1)
    // 负缓存命中：换成能返回词条的 fetcher 也不再打上游。
    expect(await lookupDictEntry(word, { fetcher: hit, now: () => now, audio })).toBeNull()
    expect(calls).toBe(1)

    now += negativeTtlMs
    const entry = await lookupDictEntry(word, { fetcher: hit, now: () => now, audio })
    expect(entry?.word).toBe(word)
    expect(entry?.senses).toEqual(['n. a test meaning'])
    expect(calls).toBe(2)

    // 正缓存命中：即使 fetcher 抛错也不调用。
    const cached = await lookupDictEntry(word, {
      fetcher: async () => {
        calls++
        throw new Error('should not be called')
      },
      now: () => now + 1000,
      audio,
    })
    expect(cached?.word).toBe(word)
    expect(calls).toBe(2)
  })

  it('上游抛错不写负缓存：同一时刻下一次请求能成功', async () => {
    const word = newWord('err')
    let now = 2_000_000
    let calls = 0
    expect(
      await lookupDictEntry(word, {
        fetcher: async () => {
          calls++
          throw new Error('upstream down')
        },
        now: () => now,
        audio,
      }),
    ).toBeNull()
    expect(calls).toBe(1)

    const entry = await lookupDictEntry(word, {
      fetcher: async () => {
        calls++
        return validJson(word)
      },
      now: () => now,
      audio,
    })
    expect(entry?.word).toBe(word)
    expect(calls).toBe(2)
  })

  it('同一词并发未命中只发一次外部请求，所有调用方拿到同一结果', async () => {
    const word = newWord('sgl')
    const now = 3_000_000
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetcher = async () => {
      calls++
      await gate
      return validJson(word)
    }

    const p1 = lookupDictEntry(word, { fetcher, now: () => now, audio })
    const p2 = lookupDictEntry(word, { fetcher, now: () => now, audio })
    await new Promise((r) => setTimeout(r, 50))
    expect(calls).toBe(1)
    release()
    const [a, b] = await Promise.all([p1, p2])
    expect(a?.word).toBe(word)
    expect(b).toEqual(a)
    expect(calls).toBe(1)
  })
})
