/**
 * ⭐ **句子知识点**（`articles.tips` 的新结构，2026-12-24 定）。
 *
 * 一份结构只服务三件事：句型怎么搭的（grammar）、朗读怎么断怎么读（reading）、
 * 哪些词与短语真正卡住理解（lexis）。逐词读音 / 释义仍是 `articles.words`，
 * 两套东西独立；`reading` 又是 `links` 的唯一来源（见 `deriveLinks`）。
 *
 * ⚠️ 模型给的永远只是候选：这里统一收口，非法枚举 / 空文本 / 跨块音变一律不进来。
 * ⚠️ 归一化（normalize）只保证形状干净；锚点、意群拼回、块内相邻词等**语义校验**在
 *    `validateArticleKnowledge`，生产侧写入前必须过一遍。
 */

import { plainWordsOf, splitWordPunctuation } from './tokenize'
import { normalizeTips } from './types/content'
import type { ArticleTips } from './types/content'

/* ---------- 固定枚举（提示词、JSON schema、端侧展示共用这一份） ---------- */

/** 英语五大基本句型：先定位 pattern，再展开 parts */
export const SENTENCE_PATTERNS = ['SV', 'SVO', 'SVC', 'SVOO', 'SVOC'] as const
export type SentencePattern = (typeof SENTENCE_PATTERNS)[number]
export const SENTENCE_PATTERN_LABELS: Record<SentencePattern, string> = {
  SV: '主谓',
  SVO: '主谓宾',
  SVC: '主系表',
  SVOO: '主谓双宾',
  SVOC: '主谓宾宾补',
}

/** 句型成分角色：只认这七个，不许模型自造 */
export const GRAMMAR_PART_ROLES = ['S', 'V', 'O', 'C', 'IO', 'DO', 'OC'] as const
export type GrammarPartRole = (typeof GRAMMAR_PART_ROLES)[number]
export const GRAMMAR_PART_LABELS: Record<GrammarPartRole, string> = {
  S: '主语',
  V: '谓语',
  O: '宾语',
  C: '表语',
  IO: '间接宾语',
  DO: '直接宾语',
  OC: '宾语补足语',
}

/** 非主干修饰成分（句型定位之后再说具体） */
export const GRAMMAR_MODIFIER_ROLES = ['ADV', 'ADJ', 'PREP', 'CLAUSE', 'OTHER'] as const
export type GrammarModifierRole = (typeof GRAMMAR_MODIFIER_ROLES)[number]
export const GRAMMAR_MODIFIER_LABELS: Record<GrammarModifierRole, string> = {
  ADV: '状语',
  ADJ: '定语',
  PREP: '介词短语',
  CLAUSE: '从句',
  OTHER: '修饰语',
}

/** 块内词界音变类型：与「小写 id」稳定对应 */
export const READING_SOUND_TYPES = ['link', 'unreleased', 'flap', 'assimilation', 'elision'] as const
export type ReadingSoundType = (typeof READING_SOUND_TYPES)[number]
export const READING_SOUND_LABELS: Record<ReadingSoundType, string> = {
  link: '连读',
  unreleased: '失爆',
  flap: '闪音',
  assimilation: '同化',
  elision: '省音',
}

export const LEXIS_KINDS = ['word', 'phrase'] as const
export type LexisKind = (typeof LEXIS_KINDS)[number]
export const LEXIS_KIND_LABELS: Record<LexisKind, string> = { word: '词汇', phrase: '短语' }

/* ---------- 结构 ---------- */

export interface GrammarPart {
  role: GrammarPartRole
  /** 原句里的完整成分（逐字子串） */
  text: string
  /** 这个成分里要抓住的关键词（逐字来自 text） */
  keyword: string
  note: string
}

export interface GrammarModifier {
  role: GrammarModifierRole
  text: string
  /** 修饰的是句中哪个词（逐字来自分句） */
  modifies: string
  note: string
}

export interface GrammarClause {
  /** 这个分句的英文原文（逐字来自正文；可带句末标点） */
  text: string
  pattern: SentencePattern
  /** 连接上一个分句的词（and / but / because…）；首个分句或没有连接词 = null */
  connector: string | null
  parts: GrammarPart[]
  modifiers: GrammarModifier[]
}

export interface ArticleGrammar {
  clauses: GrammarClause[]
}

export interface ReadingWeak {
  /** 块内的功能词原文 */
  text: string
  /** 弱读读法（如 /tə/、/ən/；不写整词音标表） */
  say: string
}

export interface ReadingSound {
  type: ReadingSoundType
  /** 同一意群内相邻的两个词（原词形；由代码映射到 words 下标） */
  between: [string, string]
  /** 简化读法 / 做法 */
  say: string
  note: string
}

export interface ReadingChunk {
  /** 英文原句的连续片段；块与块之间就是停顿 */
  text: string
  /** 一块一句人话：这块是什么意思、在句中起什么作用（给用户看懂，不是语法名） */
  meaning: string
  /** 本块里要重读的词（逐字来自块内） */
  stress: string[]
  weak: ReadingWeak[]
  sound: ReadingSound[]
}

export interface ArticleReading {
  chunks: ReadingChunk[]
}

export interface LexisItem {
  kind: LexisKind
  /** 展示标题（词形或短语框架） */
  text: string
  /** 原句中的锚点（必须逐字出现） */
  inSentence: string
  meaning: string
  usage: string
  /** 可套用的结构；没有就 null */
  pattern: string | null
}

export interface ArticleKnowledge {
  schemaVersion: 1
  grammar: ArticleGrammar
  reading: ArticleReading
  lexis: LexisItem[]
}

/**
 * ⭐ **面向学习者的自然语言建议**（2026-12-24 最终口径，新句默认形状）。
 *
 * 字段只有三个，值都是老师写给学生的纯文本建议；字段自己的写作提示在生成提示词里，
 * 代码不再拆 parts / stress / sound，也不校验锚点或句型枚举。
 * 旧的 `ArticleKnowledge` 只用来读取 B429/B430 的存量数据，不再由生成提示词产出。
 */
export interface ArticleAdvice {
  /** 句型骨架：这句话是怎么搭起来的 */
  grammar: string
  /** 朗读意群：怎么分段、连读/重读/弱读 */
  reading: string
  /** 重点词汇和短语：哪些词卡住理解和复述、什么意思、怎么用 */
  lexis: string
}

/* ---------- 归一化 ---------- */

const PATTERN_SET: ReadonlySet<string> = new Set(SENTENCE_PATTERNS)
const PART_ROLE_SET: ReadonlySet<string> = new Set(GRAMMAR_PART_ROLES)
const MODIFIER_ROLE_SET: ReadonlySet<string> = new Set(GRAMMAR_MODIFIER_ROLES)
const SOUND_TYPE_SET: ReadonlySet<string> = new Set(READING_SOUND_TYPES)
const LEXIS_KIND_SET: ReadonlySet<string> = new Set(LEXIS_KINDS)

const MAX_CLAUSES = 8
const MAX_PARTS = 8
const MAX_MODIFIERS = 8
const MAX_CHUNKS = 12
const MAX_PER_CHUNK = 8
const MAX_LEXIS = 12

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function pickEnum<T extends string>(set: ReadonlySet<string>, v: unknown): T | null {
  return typeof v === 'string' && set.has(v) ? (v as T) : null
}

export function emptyArticleKnowledge(): ArticleKnowledge {
  return {
    schemaVersion: 1,
    grammar: { clauses: [] },
    reading: { chunks: [] },
    lexis: [],
  }
}

/** 落库 / 接口读到的结构化 tips（`schemaVersion` 是唯一判据） */
export function isArticleKnowledge(v: unknown): v is ArticleKnowledge {
  return isRecord(v) && v.schemaVersion === 1 && isRecord(v.grammar) && isRecord(v.reading) && Array.isArray(v.lexis)
}

export function emptyArticleAdvice(): ArticleAdvice {
  return { grammar: '', reading: '', lexis: '' }
}

export function isArticleAdvice(v: unknown): v is ArticleAdvice {
  return (
    isRecord(v) &&
    typeof v.grammar === 'string' &&
    typeof v.reading === 'string' &&
    typeof v.lexis === 'string'
  )
}

export function normalizeArticleAdvice(v: unknown): ArticleAdvice {
  const root = isRecord(v) ? v : {}
  return { grammar: text(root.grammar), reading: text(root.reading), lexis: text(root.lexis) }
}

function normalizeGrammarPart(v: unknown): GrammarPart | null {
  if (!isRecord(v)) return null
  const role = pickEnum<GrammarPartRole>(PART_ROLE_SET, v.role)
  const partText = text(v.text)
  const keyword = text(v.keyword)
  if (!role || !partText || !keyword) return null
  return { role, text: partText, keyword, note: text(v.note) }
}

function normalizeModifier(v: unknown): GrammarModifier | null {
  if (!isRecord(v)) return null
  const role = pickEnum<GrammarModifierRole>(MODIFIER_ROLE_SET, v.role)
  const modifierText = text(v.text)
  const modifies = text(v.modifies)
  if (!role || !modifierText || !modifies) return null
  return { role, text: modifierText, modifies, note: text(v.note) }
}

function normalizeClause(v: unknown): GrammarClause | null {
  if (!isRecord(v)) return null
  const pattern = pickEnum<SentencePattern>(PATTERN_SET, v.pattern)
  const clauseText = text(v.text)
  if (!pattern || !clauseText) return null
  const parts = (Array.isArray(v.parts) ? v.parts : [])
    .map(normalizeGrammarPart)
    .filter((x): x is GrammarPart => x !== null)
    .slice(0, MAX_PARTS)
  if (parts.length === 0) return null
  const modifiers = (Array.isArray(v.modifiers) ? v.modifiers : [])
    .map(normalizeModifier)
    .filter((x): x is GrammarModifier => x !== null)
    .slice(0, MAX_MODIFIERS)
  return { text: clauseText, pattern, connector: text(v.connector) || null, parts, modifiers }
}

function normalizeWeak(v: unknown): ReadingWeak | null {
  if (!isRecord(v)) return null
  const t = text(v.text)
  const say = text(v.say)
  return t && say ? { text: t, say } : null
}

function normalizeSound(v: unknown): ReadingSound | null {
  if (!isRecord(v)) return null
  const type = pickEnum<ReadingSoundType>(SOUND_TYPE_SET, v.type)
  const between = Array.isArray(v.between) && v.between.length === 2
    ? [text(v.between[0]), text(v.between[1])] as [string, string]
    : null
  const say = text(v.say)
  if (!type || !between || !between[0] || !between[1] || !say) return null
  return { type, between, say, note: text(v.note) }
}

function normalizeChunk(v: unknown): ReadingChunk | null {
  if (!isRecord(v)) return null
  const chunkText = text(v.text)
  if (!chunkText) return null
  const stress = (Array.isArray(v.stress) ? v.stress : [])
    .map(text)
    .filter((x) => x !== '')
    .slice(0, MAX_PER_CHUNK)
  const weak = (Array.isArray(v.weak) ? v.weak : [])
    .map(normalizeWeak)
    .filter((x): x is ReadingWeak => x !== null)
    .slice(0, MAX_PER_CHUNK)
  const sound = (Array.isArray(v.sound) ? v.sound : [])
    .map(normalizeSound)
    .filter((x): x is ReadingSound => x !== null)
    .slice(0, MAX_PER_CHUNK)
  return { text: chunkText, meaning: text(v.meaning), stress, weak, sound }
}

function normalizeLexisItem(v: unknown): LexisItem | null {
  if (!isRecord(v)) return null
  const kind = pickEnum<LexisKind>(LEXIS_KIND_SET, v.kind)
  const itemText = text(v.text)
  const inSentence = text(v.inSentence)
  const meaning = text(v.meaning)
  const usage = text(v.usage)
  if (!kind || !itemText || !inSentence || !meaning || !usage) return null
  return {
    kind,
    text: itemText,
    inSentence,
    meaning,
    usage,
    pattern: text(v.pattern) || null,
  }
}

/** 形状收口：未知字段丢掉，非法条目丢掉，数字限制上限；从不发明内容 */
export function normalizeArticleKnowledge(v: unknown): ArticleKnowledge {
  const root = isRecord(v) ? v : {}
  const grammar = isRecord(root.grammar) ? root.grammar : {}
  const clauses = (Array.isArray(grammar.clauses) ? grammar.clauses : [])
    .map(normalizeClause)
    .filter((x): x is GrammarClause => x !== null)
    .slice(0, MAX_CLAUSES)
  const reading = isRecord(root.reading) ? root.reading : {}
  const chunks = (Array.isArray(reading.chunks) ? reading.chunks : [])
    .map(normalizeChunk)
    .filter((x): x is ReadingChunk => x !== null)
    .slice(0, MAX_CHUNKS)
  const lexis = (Array.isArray(root.lexis) ? root.lexis : [])
    .map(normalizeLexisItem)
    .filter((x): x is LexisItem => x !== null)
    .slice(0, MAX_LEXIS)
  return { schemaVersion: 1, grammar: { clauses }, reading: { chunks }, lexis }
}

/** `tips` 收口：新三字段建议 / 旧结构化对象 / 更老的扁平数组都认 */
export function normalizeArticleTips(v: unknown): ArticleTips {
  if (Array.isArray(v)) return normalizeTips(v)
  if (isArticleAdvice(v)) return normalizeArticleAdvice(v)
  if (isRecord(v)) return normalizeArticleKnowledge(v)
  return []
}

/**
 * `links` 的派生口径：旧结构化知识点有 reading；新的自然语言建议不再带结构化音变，
 * 新句 links 一律不标（返回空 chunks 派生全空）；更老的扁平数组继续走旧规则。
 */
export function readingForLinks(tips: ArticleTips | undefined): ArticleReading | undefined {
  if (isArticleKnowledge(tips)) return tips.reading
  if (isArticleAdvice(tips)) return { chunks: [] }
  return undefined
}

/* ---------- 语义校验（锚点 / 拼回 / 块内） ---------- */

function coreToken(w: string): string {
  return splitWordPunctuation(w).word.toLowerCase().replace(/’/g, "'")
}

function sameToken(a: string, b: string): boolean {
  return coreToken(a) !== '' && coreToken(a) === coreToken(b)
}

function compactSpace(s: string): string {
  return s.trim().replace(/\s+/g, ' ')
}

/**
 * 校验结构化知识点的所有硬约束；空数组 = 通过。
 * `words` 只用来确认 `between` 跨的是相邻词（未传时跳过这一项索引校验）。
 */
export function validateArticleKnowledge(
  k: ArticleKnowledge,
  sentence: string,
  words?: ReadonlyArray<{ text: string }>,
): string[] {
  const errors: string[] = []
  const src = compactSpace(sentence)

  if (k.grammar.clauses.length === 0) errors.push('grammar.clauses 为空')
  for (const [ci, c] of k.grammar.clauses.entries()) {
    const at = `grammar.clauses[${ci}]`
    if (!src.includes(c.text)) errors.push(`${at}.text 不是正文逐字子串`)
    for (const [pi, p] of c.parts.entries()) {
      if (!c.text.includes(p.text)) errors.push(`${at}.parts[${pi}].text 不在本分句原文里`)
      if (!p.text.includes(p.keyword)) errors.push(`${at}.parts[${pi}].keyword 不在成分原文里`)
    }
    for (const [mi, m] of c.modifiers.entries()) {
      if (!c.text.includes(m.text)) errors.push(`${at}.modifiers[${mi}].text 不在本分句原文里`)
      if (!c.text.includes(m.modifies)) errors.push(`${at}.modifiers[${mi}].modifies 不在本分句原文里`)
    }
    if (c.connector && !src.includes(c.connector)) errors.push(`${at}.connector 不是正文逐字子串`)
  }

  if (k.reading.chunks.length === 0) {
    errors.push('reading.chunks 为空')
  } else {
    const rebuilt = compactSpace(k.reading.chunks.map((c) => c.text).join(' '))
    if (rebuilt !== src) errors.push('reading.chunks 用空格拼回去必须等于正文')
  }

  let wordCursor = 0
  for (const [ci, chunk] of k.reading.chunks.entries()) {
    const at = `reading.chunks[${ci}]`
    const tokens = plainWordsOf(chunk.text)
    if (tokens.length === 0) errors.push(`${at}.text 没有词`)
    if (words && tokens.length > 0) {
      for (const [ti, token] of tokens.entries()) {
        const actual = words[wordCursor + ti]?.text
        if (actual === undefined || !sameToken(actual, token)) {
          errors.push(`${at} 第 ${ti + 1} 个词与 words 对不上`)
          break
        }
      }
    }
    for (const s of chunk.stress) {
      if (!tokens.some((t) => sameToken(t, s))) errors.push(`${at}.stress「${s}」不在本块内`)
    }
    for (const w of chunk.weak) {
      if (!tokens.some((t) => sameToken(t, w.text))) errors.push(`${at}.weak「${w.text}」不在本块内`)
      if (chunk.stress.some((s) => sameToken(s, w.text))) errors.push(`${at}.weak「${w.text}」不能同时重读`)
    }
    const seenBoundaries = new Set<number>()
    for (const sound of chunk.sound) {
      const boundary = tokens.findIndex((t, i) => i + 1 < tokens.length && sameToken(t, sound.between[0]) && sameToken(tokens[i + 1]!, sound.between[1]))
      if (boundary < 0) {
        errors.push(`${at}.sound ${sound.between.join('‿')} 不是本块内相邻的两个词`)
      } else if (seenBoundaries.has(boundary)) {
        errors.push(`${at} 同一词界有重复 sound：${sound.between.join('‿')}`)
      } else {
        seenBoundaries.add(boundary)
      }
    }
    wordCursor += tokens.length
  }
  if (words && wordCursor !== words.length) errors.push('reading.chunks 的词数与 words 对不上')

  for (const [li, item] of k.lexis.entries()) {
    if (!src.includes(item.inSentence)) errors.push(`lexis[${li}].inSentence 不是正文逐字子串`)
  }
  return errors
}

/* ---------- links 派生 ---------- */

/** 一条 `sound` 在旧 `links[i]`（词间的一句话）里的固定展示文案 */
export function soundLinkText(sound: ReadingSound): string {
  const label = READING_SOUND_LABELS[sound.type]
  const note = sound.note ? `（${sound.note}）` : ''
  return `${label} ${sound.between[0]}‿${sound.between[1]}：${sound.say}${note}`
}

function soundAtBoundary(chunk: ReadingChunk, tokens: string[], boundary: number): ReadingSound | null {
  const left = tokens[boundary]
  const right = tokens[boundary + 1]
  if (left === undefined || right === undefined) return null
  return chunk.sound.find((s) => sameToken(left, s.between[0]) && sameToken(right, s.between[1])) ?? null
}

/**
 * `links` 只从结构化 `reading` 派生：
 *   · 块边界（停顿）必为 "";
 *   · 块内词界有 `sound` ⇒ 渲染该条；其余 "";
 *   · 返回长度恒为 `words.length - 1`；词数对不上时不猜，返回全空串。
 */
export function deriveLinks(
  reading: ArticleReading,
  words: ReadonlyArray<{ text: string }>,
): string[] {
  const links = Array.from({ length: Math.max(0, words.length - 1) }, () => '')
  if (words.length < 2) return links
  const chunkTokens = reading.chunks.map((c) => plainWordsOf(c.text))
  const total = chunkTokens.reduce((n, list) => n + list.length, 0)
  if (total !== words.length) return links
  let start = 0
  for (const [ci, chunk] of reading.chunks.entries()) {
    const tokens = chunkTokens[ci]!
    for (let i = 0; i + 1 < tokens.length; i++) {
      const sound = soundAtBoundary(chunk, tokens, i)
      if (sound) links[start + i] = soundLinkText(sound)
    }
    start += tokens.length
  }
  return links
}
