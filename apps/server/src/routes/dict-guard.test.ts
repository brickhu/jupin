import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const ROUTE = read('./dict.ts')
const SERVICE = read('../services/dict.ts')

describe('公开词典接口的防滥用契约', () => {
  it('先校验词形，再按客户端地址限流；429 带 Retry-After 且不进入查词', () => {
    expect(ROUTE).toContain('parseDictQuery(raw)')
    expect(ROUTE).toContain("from '@hono/node-server/conninfo'")
    expect(ROUTE).toContain('getConnInfo(c).remote.address')
    expect(ROUTE).toContain("c.req.header('x-forwarded-for')")
    expect(ROUTE).toContain('new FixedWindowRateLimiter(DICT_LOOKUP_LIMIT, DICT_LOOKUP_WINDOW_MS)')
    expect(ROUTE).toContain("c.header('Retry-After', String(gate.retryAfterSec))")
    expect(ROUTE).toContain('code: \'RATE_LIMITED\'')
    expect(ROUTE.indexOf('parseDictQuery(raw)')).toBeLessThan(ROUTE.indexOf('dictLookupLimiter.consume(clientKey)'))
    expect(ROUTE.indexOf('dictLookupLimiter.consume(clientKey)')).toBeLessThan(ROUTE.indexOf('await lookupDictEntry(word)'))
    expect(ROUTE).toContain('429: errorResponse(')
  })

  it('服务层用有上限 TTL 负缓存 + 同词单飞；只有确认不存在才写负缓存', () => {
    expect(SERVICE).toContain('new TtlCache<string, true>(DICT_NEGATIVE_TTL_MS, NEGATIVE_CACHE_MAX_ENTRIES)')
    expect(SERVICE).toContain('const inFlightLookups = new Map<string, Promise<DictEntryView | null>>()')
    expect(SERVICE).toContain('const existing = inFlightLookups.get(word)')
    expect(SERVICE).toContain('if (negativeDictCache.get(word, now)) return null')
    const missBranch = SERVICE.slice(SERVICE.indexOf('const parsed = parseYoudaoEntry(json, word)'), SERVICE.indexOf('await saveDictEntry(parsed)'))
    expect(missBranch).toContain('negativeDictCache.set(word, true, now)')
    const fetchCatch = SERVICE.slice(SERVICE.indexOf('json = await fetcher(word)'), SERVICE.indexOf('const parsed = parseYoudaoEntry(json, word)'))
    expect(fetchCatch).not.toContain('negativeDictCache.set')
  })

  it('词形上限与表字段一致，并且只接受英文词字符', () => {
    expect(SERVICE).toContain('export const MAX_DICT_WORD_LENGTH = 64')
    expect(SERVICE).toContain("if (!text || text.length > MAX_DICT_WORD_LENGTH) return null")
    expect(SERVICE).toMatch(/if \(!\/\^\[A-Za-z\]\+/)
  })
})
