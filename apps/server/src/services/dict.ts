import { eq } from 'drizzle-orm'
import { cleanVocabWord, type DictEntryView, type DictExample, type DictVariant } from '@jushuo/shared'

import { db } from '../db'
import { articles, dictEntries } from '../db/schema'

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
 * ## 取数顺序（"先从我们数据流里取"）
 *
 *   ① `dict_entries` 命中 ⇒ 直接返回（同一个词第二次查**不发外网**）；
 *   ② 未命中 ⇒ 拉有道 jsonapi → 解析 → **写库** → 返回；
 *   ③ 有道失败 / 查不到 ⇒ 用**这句正文**的 `articles.words[]`（ipa + meaning）兜底，
 *      标 `source=article`，**不写库**（下次仍会重试有道）。
 *
 * ## 存什么
 *
 * 只存**解析后的展示字段**：headword / 英美音标 / 义项 / 变体 / 中英例句 / 助记 / AI 释义。
 * 原始 JSON（30–200KB/词）不落库。字段可能为空 —— 空就是空，不补默认值。
 *
 * ⚠️ 有道是**第三方、无 SLA 的公开接口**：任何失败都不许把查词面板变成 500，
 *    最差也要退到「正文兜底」或 `null`，并把原因写进日志。
 * ⚠️ 解析器对字段形状**必须宽容**：`return-phrase` 有时是字符串、有时是 `{l:{i}}`，
 *    英语/美语音标不是每个词都有 —— 已实测（2026-12-14）。
 */

const YOUDAO_JSONAPI = 'https://dict.youdao.com/jsonapi'
/** 查词是用户点了词之后在等的接口 —— 超过这个时间就先让面板报"没取到" */
const FETCH_TIMEOUT_MS = 8_000
const MAX_EXAMPLES = 3
const MAX_MNEMONICS = 2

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
    source: 'youdao',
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
    /** 兜底词条从不写库，但历史行可能留着这个值 —— 原样告诉端上 */
    source: (row.source === 'article' ? 'article' : 'youdao') as 'youdao' | 'article',
    fetchedAt: row.fetchedAt.getTime(),
  }
}

async function readFromDb(word: string): Promise<DictEntryView | null> {
  const [row] = await db.select().from(dictEntries).where(eq(dictEntries.word, word)).limit(1)
  return row ? viewOf(row) : null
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
    source: entry.source,
    fetchedAt: new Date(entry.fetchedAt),
  }
  /**
   * ⚠️ 正文兜底（source=article）只**补空**，绝不覆盖已有的完整词条：
   *    它缺例句 / 变体 / 助记 —— 用 upsert 会把一个好词条降级成残缺的。
   *    完整词条（youdao）才允许覆盖（下次查词升级那条路）。
   */
  if (entry.source === 'article') {
    await db.insert(dictEntries).ignore().values(values)
    return
  }
  await db.insert(dictEntries).values(values).onDuplicateKeyUpdate({ set: values })
}

/**
 * 有道的兜底：**这句正文**里就有这个词的音标与句中释义。
 *
 * ⚠️ 只在这一句里找（`articleId` 由词卡带上来）—— 不扫全表：
 *    那会变成一次代价不确定的 JSON 全表搜索，而用户点的词一定来自当前这句。
 * ⚠️ 兜底结果**不写 `dict_entries`**：它缺例句/变体/助记，
 *    写进去会让下一次查词永远拿不到完整数据。
 */
async function articleFallback(word: string, articleId: string): Promise<DictEntryView | null> {
  if (!articleId) return null
  const [row] = await db
    .select({ words: articles.words })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  const words = Array.isArray(row?.words) ? row.words : []
  const hit = words.find((w) => cleanVocabWord(w?.text ?? '') === word)
  if (!hit) return null
  const ipa = str(hit.ipa).replace(/^\/+|\/+$/g, '')
  const meaning = str(hit.meaning)
  if (!ipa && !meaning) return null
  return {
    word,
    headword: word,
    phonetic: { us: ipa, uk: '' },
    senses: meaning ? [meaning] : [],
    variants: [],
    examples: [],
    mnemonics: [],
    aiDefinition: '',
    source: 'article',
    fetchedAt: Date.now(),
  }
}

export interface LookupDictOptions {
  /** 词卡所在的句子 —— 有道失败时用它的词表兜底 */
  articleId?: string
  /** 测试注入：默认走 `fetchYoudaoJson` */
  fetcher?: (word: string) => Promise<unknown>
}

/**
 * ⭐ **查一个词**（服务端唯一的查词实现）。
 *
 * 保证不抛：任何第三方失败都退化成 `null` 或正文兜底。
 */
export async function lookupDictEntry(
  raw: string,
  opts: LookupDictOptions = {},
): Promise<DictEntryView | null> {
  const word = cleanVocabWord(raw)
  if (!word) return null

  const cached = await readFromDb(word)
  /**
   * ⚠️ 正文兜底写进库的那条（source=article）**不是终点**：
   *    它只有音标 + 句中释义。下次再查这个词时先拿它兜底，
   *    但仍然会再问一次有道 —— 拿到完整数据就覆盖升级。
   */
  if (cached && cached.source !== 'article') return cached

  const fetcher = opts.fetcher ?? fetchYoudaoJson
  try {
    const json = await fetcher(word)
    const entry = parseYoudaoEntry(json, word)
    if (entry) {
      await saveDictEntry(entry)
      return entry
    }
    console.warn('[dict] 有道没有这个词：' + word)
  } catch (err) {
    console.warn('[dict] 有道查词失败（' + word + '）：' + (err as Error)?.message)
  }

  /** 有道这条路断了：优先用刚才那个（可能是 article 的）缓存，其次现场从正文拼 */
  return cached ?? articleFallback(word, opts.articleId ?? '')
}
