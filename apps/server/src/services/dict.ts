import { eq } from 'drizzle-orm'
import { cleanVocabWord, type DictEntryView, type DictExample, type DictVariant } from '@jushuo/shared'

import { db } from '../db'
import { dictEntries } from '../db/schema'
import { TtlCache } from '../lib/ttl-cache'
import { acquireDictAudioRefs, dictAudioRefsOfKeys, type AcquireDictAudioOptions } from './dict-audio'

/**
 * ⭐⭐ **词典** —— 服务端唯一的查词入口（prd §7.12）。
 *
 * ## 为什么要有它（端上直连的问题）
 *
 * 原来小程序直接调 `dict.youdao.com/jsonapi`：
 *   · 每个用户的手机都要走外网、都要自己配 `request` 合法域名；
 *   · 缓存只在**那台手机**上（换设备/清缓存就重拉）；
 *   · 解析规则在端上，想给词卡加字段就得发新版本。
 * 现在拉取与解析都在服务端，端上只认我们自己的接口（`GET /api/dict/:word`）。
 *
 * ## 取数顺序（纯词典 API）
 *
 *   ① `dict_entries` 命中 ⇒ 直接返回（同一个词第二次查**不发外网**）；
 *   ② 未命中 ⇒ 拉有道 jsonapi → 解析 → **写库** → 返回；
 *   ③ 有道失败 / 查不到 ⇒ 回 `null`（端上说「词典没取到」，**不拿正文兜底**）。
 *
 * ⚠️ 2026-12-14 用户定：**走纯词典 API**，接口不再收 `articleId`。
 *    「用当前这句正文的词表拼一条最小词条」那条路已删除 —— 它会把
 *    `source=article` 的残缺词条混进词库，还要处理"下次查词升级"与
 *    "复习卡跳过缺词条"两个边角；代价是真查不到时不能收词（prd §7.12 已写）。
 *
 * ## 存什么
 *
 * 只存**解析后的展示字段**：headword / 英美音标 / 义项 / 变体 / 中英例句 / 助记 / AI 释义。
 * 原始 JSON（30–200KB/词）不落库。字段可能为空 —— 空就是空，不补默认值。
 *
 * ⚠️ 有道是**第三方、无 SLA 的公开接口**：任何失败都不许把查词面板变成 500，
 *    最差退成 `null`，并把原因写进日志。
 * ⚠️ 解析器对字段形状**必须宽容**：`return-phrase` 有时是字符串、有时是 `{l:{i}}`，
 *    英语/美语音标不是每个词都有 —— 已实测（2026-12-14）。
 */

const YOUDAO_JSONAPI = 'https://dict.youdao.com/jsonapi'
/** 查词是用户点了词之后在等的接口 —— 超过这个时间就先让面板报"没取到" */
const FETCH_TIMEOUT_MS = 8_000
/** 与 `dict_entries.word` 的 varchar(64) 一致 */
export const MAX_DICT_WORD_LENGTH = 64
/** “词典确认没有”只在内存里保留 5 分钟；上游错误不入负缓存 */
export const DICT_NEGATIVE_TTL_MS = 5 * 60_000
const NEGATIVE_CACHE_MAX_ENTRIES = 5_000
const MAX_EXAMPLES = 3
const MAX_MNEMONICS = 2

/**
 * ⭐ 公开查词入口的词形校验：与词库字段上限一致（64），只收英文单词字符
 *    （字母、词内撇号、连字符），不接受空白 / 标点 / 数字 / 超长。返回归一后的小写词。
 */
export function parseDictQuery(raw: unknown): string | null {
  const text = String(raw ?? '').trim()
  if (!text || text.length > MAX_DICT_WORD_LENGTH) return null
  if (!/^[A-Za-z]+(?:['-][A-Za-z]+)*$/.test(text)) return null
  const word = cleanVocabWord(text)
  return word && word.length <= MAX_DICT_WORD_LENGTH ? word : null
}

type Json = Record<string, unknown>

function asRecord(v: unknown): Json | null {
  return v && typeof v === 'object' ? (v as Json) : null
}

function firstOf(v: unknown): unknown {
  return Array.isArray(v) ? v[0] : v
}

/**
 * 取一个「可能是字符串 / 可能是 { l: { i } } / 可能是字符串数组」的字段。
 *
 * 有道同一个字段在不同词上形状不同（实测 `return-phrase` 两种都出现过）——
 * 所以这里统一走它，不在每个字段旁边各写一遍。
 */
function textOf(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (Array.isArray(v)) {
    return v.map((x) => textOf(x)).filter(Boolean).join(' ')
  }
  const obj = asRecord(v)
  if (!obj) return ''
  const l = asRecord(obj.l)
  if (l && l.i !== undefined) return textOf(l.i)
  if (obj.i !== undefined) return textOf(obj.i)
  if (obj.word !== undefined) return textOf(obj.word)
  return ''
}

/** 去 HTML 标签 + 常见实体（AI 释义里带 `<span class="highlight-important">`） */
export function stripHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/** 音标里的斜杠去掉（端上会自己加 `/…/`，不重复） */
function barePhonetic(v: unknown): string {
  return str(v).replace(/^\/+|\/+$/g, '').trim()
}

function sensesOf(json: Json): string[] {
  const ecWord = asRecord(firstOf(asRecord(json.ec)?.word))
  const trs = Array.isArray(ecWord?.trs) ? (ecWord?.trs as unknown[]) : []
  const out: string[] = []
  for (const tr of trs) {
    const oneList = Array.isArray(asRecord(tr)?.tr) ? (asRecord(tr)?.tr as unknown[]) : []
    for (const one of oneList) {
      const rawI = asRecord(asRecord(one)?.l)?.i
      const list = Array.isArray(rawI) ? rawI : rawI === undefined ? [] : [rawI]
      for (const line of list) {
        for (const part of textOf(line).split(/[；;]/)) {
          const t = part.trim()
          if (t) out.push(t)
        }
      }
    }
  }
  return out
}

function variantsOf(json: Json): DictVariant[] {
  const out: DictVariant[] = []
  const seen = new Set<string>()
  const sources = [
    asRecord(firstOf(asRecord(json.expand_ec)?.word))?.wfs,
    asRecord(firstOf(asRecord(json.ec)?.word))?.wfs,
  ]
  for (const wfs of sources) {
    for (const raw of Array.isArray(wfs) ? wfs : []) {
      const item = asRecord(raw)
      const name = str(item?.name)
      const value = str(item?.value)
      if (!name || !value) continue
      const key = name + '=' + value
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ name, value })
    }
  }
  return out
}

function examplesOf(json: Json): DictExample[] {
  const out: DictExample[] = []
  const seen = new Set<string>()
  const push = (en: string, zh: string): void => {
    const e = stripHtml(en)
    const z = stripHtml(zh)
    if (!e || !z || seen.has(e)) return
    seen.add(e)
    out.push({ en: e, zh: z })
  }

  /** ① 双语例句（最常用；`sentence` 是干净文本，`sentence-eng` 带 <b>） */
  const pair = asRecord(json.blng_sents_part)?.['sentence-pair']
  for (const raw of Array.isArray(pair) ? pair : []) {
    const item = asRecord(raw)
    push(str(item?.sentence) || str(item?.['sentence-eng']), str(item?.['sentence-translation']))
    if (out.length >= MAX_EXAMPLES) return out
  }

  /** ② 展开释义里的例句（柯林斯 / 牛津 / 真题） */
  const transList = asRecord(firstOf(asRecord(json.expand_ec)?.word))?.transList
  for (const tr of Array.isArray(transList) ? transList : []) {
    const content = asRecord(asRecord(tr)?.content)
    const sents = Array.isArray(content?.sents) ? (content?.sents as unknown[]) : []
    for (const sent of sents) {
      const s = asRecord(sent)
      push(str(s?.sentOrig), str(s?.sentTrans))
      if (out.length >= MAX_EXAMPLES) return out
    }
  }
  return out
}

function mnemonicsOf(json: Json): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (v: unknown): void => {
    const t = stripHtml(textOf(v))
    if (!t || seen.has(t)) return
    seen.add(t)
    out.push(t)
  }

  /** ① 谐音助记（"阿婆用破桶…"） */
  const homophone = asRecord(json.wordMnemonic)?.homophoneMnemonics
  for (const raw of Array.isArray(homophone) ? homophone : []) {
    push(asRecord(raw)?.story)
    if (out.length >= MAX_MNEMONICS) return out
  }
  /** ② 词根词缀助记（`individual.mnemonic.method`） */
  push(asRecord(asRecord(json.individual)?.mnemonic)?.method)
  return out
}

function aiDefinitionOf(json: Json): string {
  const words = asRecord(json.aiDefinition)?.words
  const first = asRecord(firstOf(words))
  return stripHtml(str(first?.content) || textOf(first?.content))
}

function headwordOf(json: Json, word: string): string {
  const ec = asRecord(firstOf(asRecord(json.ec)?.word))
  /** ⭐ 屈折形的原形在 `prototype` 里（opportunities → opportunity），比 return-phrase 可靠 */
  const proto = textOf(ec?.prototype).toLowerCase()
  if (proto) return proto
  const ret = textOf(ec?.['return-phrase']) || textOf(asRecord(firstOf(asRecord(json.simple)?.word))?.['return-phrase'])
  return ret.toLowerCase() || word
}

/**
 * ⭐ **有道 jsonapi → 我们的词条**（纯函数，单测的入口）。
 *
 * 没有词义、也没有例句 ⇒ 返回 `null`（"词典里没这个词"）。
 * 音标 / 助记 / AI 释义有则带，不硬凑。
 */
export function parseYoudaoEntry(json: unknown, query: string): DictEntryView | null {
  const word = cleanVocabWord(query)
  if (!word) return null
  const root = asRecord(json)
  if (!root) return null

  const ec = asRecord(firstOf(asRecord(root.ec)?.word))
  const simple = asRecord(firstOf(asRecord(root.simple)?.word))
  if (!ec && !simple) return null

  const senses = sensesOf(root)
  const examples = examplesOf(root)
  if (senses.length === 0 && examples.length === 0) return null

  return {
    word,
    headword: headwordOf(root, word) || word,
    phonetic: {
      us: barePhonetic(ec?.usphone ?? simple?.usphone),
      uk: barePhonetic(ec?.ukphone ?? simple?.ukphone),
    },
    senses,
    variants: variantsOf(root),
    examples,
    mnemonics: mnemonicsOf(root),
    aiDefinition: aiDefinitionOf(root),
    /** 发音在 lookupDictEntry 里补齐（这里只保证形状完整） */
    audio: { us: null, uk: null },
    fetchedAt: Date.now(),
  }
}

/** 默认拉取器 —— 单独抽出来，测试可以换掉（不在单测里打外网） */
export async function fetchYoudaoJson(word: string): Promise<unknown> {
  const res = await fetch(YOUDAO_JSONAPI + '?q=' + encodeURIComponent(word), {
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (jushuo dictionary)' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error('有道返回 HTTP ' + res.status)
  return (await res.json()) as unknown
}

/** 库里的行 → 端上/词卡用的视图 */
function viewOf(row: typeof dictEntries.$inferSelect): DictEntryView {
  return {
    word: row.word,
    headword: row.headword || row.word,
    phonetic: { us: row.phoneticUs, uk: row.phoneticUk },
    senses: row.senses ?? [],
    variants: row.variants ?? [],
    examples: row.examples ?? [],
    mnemonics: row.mnemonics ?? [],
    aiDefinition: row.aiDefinition ?? '',
    audio: dictAudioRefsOfKeys(row.audioUsKey, row.audioUkKey),
    fetchedAt: row.fetchedAt.getTime(),
  }
}

/**
 * 读库。`source` 不对外下发，但**要在内部认**：
 * 早期（同一天）正文兜底写进来的 `source=article` 行是残缺的，
 * 不能当成正常词条返回 —— 下次查词时忽略它、重新问有道并覆盖。
 */
async function readFromDb(word: string): Promise<{
  entry: DictEntryView
  source: string
  keys: { us: string | null; uk: string | null }
} | null> {
  const [row] = await db.select().from(dictEntries).where(eq(dictEntries.word, word)).limit(1)
  return row
    ? {
        entry: viewOf(row),
        source: row.source,
        keys: { us: row.audioUsKey ?? null, uk: row.audioUkKey ?? null },
      }
    : null
}

export async function saveDictEntry(entry: DictEntryView): Promise<void> {
  const values = {
    word: entry.word,
    headword: entry.headword,
    phoneticUs: entry.phonetic.us,
    phoneticUk: entry.phonetic.uk,
    senses: entry.senses,
    variants: entry.variants,
    examples: entry.examples,
    mnemonics: entry.mnemonics,
    aiDefinition: entry.aiDefinition,
    /** 列保留作来源（当前只有有道）；接口不再下发 `source` */
    source: 'youdao',
    fetchedAt: new Date(entry.fetchedAt),
  }
  await db.insert(dictEntries).values(values).onDuplicateKeyUpdate({ set: values })
}

export interface LookupDictOptions {
  /** 测试注入：默认走 `fetchYoudaoJson` */
  fetcher?: (word: string) => Promise<unknown>
  /** 测试注入：当前时刻（毫秒）；影响负缓存 TTL */
  now?: () => number
  /** 测试注入：词典发音的拉取 / 存储 */
  audio?: AcquireDictAudioOptions
}

/** 本进程缓存“词典确认没这个词”，只放过期，不写库 */
const negativeDictCache = new TtlCache<string, true>(DICT_NEGATIVE_TTL_MS, NEGATIVE_CACHE_MAX_ENTRIES)
/** 同词并发查词只允许一个在途请求（连同音频解析 / 写库），后到者等同一份结果 */
const inFlightLookups = new Map<string, Promise<DictEntryView | null>>()

/**
 * ⭐ **查一个词**（服务端唯一的查词实现）。
 *
 * 保证不抛：任何第三方失败都退化成 `null`。
 */
export async function lookupDictEntry(
  raw: string,
  opts: LookupDictOptions = {},
): Promise<DictEntryView | null> {
  const word = cleanVocabWord(raw)
  if (!word) return null

  const existing = inFlightLookups.get(word)
  if (existing) return existing

  const task = resolveDictLookup(word, opts)
  inFlightLookups.set(word, task)
  try {
    return await task
  } finally {
    if (inFlightLookups.get(word) === task) inFlightLookups.delete(word)
  }
}

/**
 * 实际查库 / 拉有道 / 取发音。单飞由 `lookupDictEntry` 保证。
 * ⚠️ 只有“请求成功且解析确认词条不存在”才写入负缓存；网络 / 超时 / HTTP 错 /
 *    JSON 解析错都不写，下一次请求可以立刻重试上游。
 */
async function resolveDictLookup(
  word: string,
  opts: LookupDictOptions,
): Promise<DictEntryView | null> {
  const now = (opts.now ?? Date.now)()
  const cached = await readFromDb(word)
  /** 完整的（youdao）缓存直接命中；旧的 article 行不返回，下面重新问有道覆盖它 */
  let entry: DictEntryView | null = null
  let keys: { us: string | null; uk: string | null } = { us: null, uk: null }
  if (cached && cached.source !== 'article') {
    entry = cached.entry
    keys = cached.keys
  } else {
    if (negativeDictCache.get(word, now)) return null

    const fetcher = opts.fetcher ?? fetchYoudaoJson
    let json: unknown
    try {
      json = await fetcher(word)
    } catch (err) {
      console.warn('[dict] 有道查词失败（' + word + '）：' + (err as Error)?.message)
      return null
    }
    const parsed = parseYoudaoEntry(json, word)
    if (!parsed) {
      negativeDictCache.set(word, true, now)
      console.warn('[dict] 有道没有这个词：' + word)
      return null
    }
    await saveDictEntry(parsed)
    entry = parsed
  }
  if (!entry) return null

  /**
   * ⭐ 发音静态存储：缺哪个口音就拉哪个，写我们的对象存储，并把 key 记回词条。
   *    这一步失败只是 audio=null（端侧回退直连 / TTS），不影响文本返回。
   */
  const audio = await acquireDictAudioRefs(word, keys, opts.audio)
  if (audio.changed) {
    await db
      .update(dictEntries)
      .set({ audioUsKey: audio.keys.us, audioUkKey: audio.keys.uk })
      .where(eq(dictEntries.word, word))
  }
  return { ...entry, audio: audio.refs }
}
