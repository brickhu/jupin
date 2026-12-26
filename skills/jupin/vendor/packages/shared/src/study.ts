/**
 * ⭐ 句子的「知识点」v2（2026-12-26 定）。
 *
 * 一句话的知识点按教学顺序：
 *   · words[] 上的读法 —— `stress`（1 重读 / -1 弱读 / 0 普通）、`pauseAfter`（意群边界 / 停顿）、
 *                        `after`（词间连读 / 失爆等）直接长在词表的每个词上
 *   · pronunciation —— 老师讲“具体怎么读”的普通文字（可空）
 *   · grammar       —— 语法知识点（可空）
 *   · lexis         —— 重点词汇 / 短语知识点（可空）
 *
 * ⚠️ 读法只有 `words` 这一份：不再存 `reading` 字符串、`links` 或 `chunks` 数组。
 * ⚠️ 模型判断时仍可先写行内标记草稿（`**…**` 重读 · `~~…~~` 弱读 · `‿` 连读 · `(t)` 失爆 · ` / ` 停顿），
 *    但**落盘前必须**先过 `validateReading`，再用 `readingWordMarks` 解析进上面的逐词字段。
 * ⚠️ 有就写，没有不要硬编：`pronunciation` 可以是空串，`grammar` / `lexis` 可以是空数组。
 */

import { LEXIS_KINDS, READING_SOUND_TYPES, SENTENCE_PATTERNS } from './knowledge'
import type { LexisKind, ReadingSoundType, SentencePattern } from './knowledge'
import { plainWordsOf } from './tokenize'

export const STUDY_SCHEMA_VERSION = 2 as const

/** 一条语法知识点：一个分句 / 一个句型点 */
export interface StudyGrammarPoint {
  /** 知识点名（如「主句」「when 从句」） */
  text: string
  /** 五大句型之一：SV / SVO / SVC / SVOO / SVOC */
  pattern: SentencePattern
  /** 原句中的逐字片段（给页面高亮；没有就省略） */
  quote?: string
  /** 老师口吻的讲解 */
  note: string
}

/** 一条重点词汇 / 短语知识点 */
export interface StudyLexisPoint {
  kind: LexisKind
  /** 要讲的词或短语（可用原形） */
  text: string
  /** 原句中的逐字片段（给页面高亮；没有就省略） */
  quote?: string
  /** 在本句里的意思 + 用法 */
  note: string
}

export interface ArticleStudy {
  schemaVersion: typeof STUDY_SCHEMA_VERSION
  pronunciation: string
  grammar: StudyGrammarPoint[]
  lexis: StudyLexisPoint[]
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function compactSpace(s: string): string {
  return s.trim().replace(/\s+/g, ' ')
}

const PATTERN_SET: ReadonlySet<string> = new Set(SENTENCE_PATTERNS)
const LEXIS_KIND_SET: ReadonlySet<string> = new Set(LEXIS_KINDS)

/* ---------- reading：行内标记的解析与校验 ---------- */

interface ReadingChar {
  ch: string
  stress: boolean
  weak: boolean
  unreleased: boolean
  linkAfter: boolean
  pauseAfter: boolean
}

interface ReadingScan {
  chars: ReadingChar[]
  plain: string
  errors: string[]
}

/**
 * 扫一遍带标记的句子：记下每个字的标记状态，并还原出无标记的纯文本。
 * ⚠️ 只认这几套约定符号；遇到没成对的 * / ~ 直接报错。
 */
function scanReading(reading: string): ReadingScan {
  const chars: ReadingChar[] = []
  const errors: string[] = []
  let stress = false
  let weak = false
  const push = (ch: string, unreleased = false): void => {
    chars.push({ ch, stress, weak, unreleased, linkAfter: false, pauseAfter: false })
  }
  /** 把边界标记打在最近一个非空白字符上 */
  const markLast = (prop: 'linkAfter' | 'pauseAfter'): void => {
    for (let j = chars.length - 1; j >= 0; j--) {
      const c = chars[j]!
      if (c.ch === ' ') continue
      const other = prop === 'linkAfter' ? c.pauseAfter : c.linkAfter
      if (other) errors.push('同一个词后不能同时标连读/失爆和停顿')
      c[prop] = true
      return
    }
  }

  for (let i = 0; i < reading.length; i++) {
    const ch = reading[i]!
    if (ch === '*' && reading[i + 1] === '*') {
      stress = !stress
      i++
      if (stress && weak) errors.push('重读和弱读标记不能重叠')
      continue
    }
    if (ch === '~' && reading[i + 1] === '~') {
      weak = !weak
      i++
      if (stress && weak) errors.push('重读和弱读标记不能重叠')
      continue
    }
    if (ch === '‿') {
      const before = reading[i - 1] ?? ''
      const after = reading[i + 1] ?? ''
      if (!before || !after || /\s/.test(before) || /\s/.test(after)) {
        errors.push('‿ 要夹在两个词之间，前后不能有空格')
      }
      push(' ')
      markLast('linkAfter')
      continue
    }
    if (ch === '/') {
      const before = reading[i - 1] ?? ''
      const after = reading[i + 1] ?? ''
      if (/\s/.test(before) && /\s/.test(after)) {
        markLast('pauseAfter')
        push(' ')
        continue
      }
      push(ch)
      continue
    }
    if (ch === '(') {
      const m = /^\(([A-Za-z']+)\)/.exec(reading.slice(i))
      const before = reading[i - 1] ?? ''
      if (m && before !== '' && !/\s/.test(before)) {
        for (const c of m[1]!) push(c, true)
        i += m[0].length - 1
        continue
      }
      push(ch)
      continue
    }
    if (ch === '*' || ch === '~') {
      errors.push('有没成对的 ' + ch + ' 标记')
      push(ch)
      continue
    }
    push(ch)
  }

  if (stress) errors.push('** 没有闭合')
  if (weak) errors.push('~~ 没有闭合')
  return { chars, plain: chars.map((c) => c.ch).join(''), errors }
}

/** 去掉行内标记后的纯文本（用于校验 / 对齐；不能当展示文本用） */
export function readingPlainText(reading: string): string {
  return compactSpace(scanReading(reading).plain)
}

/** 校验 `reading`：标记合法，且去掉标记后与原句逐字一致 */
export function validateReading(reading: string, sentence: string): string[] {
  const raw = String(reading ?? '').trim()
  if (raw === '') return ['reading 为空']
  const scan = scanReading(raw)
  const errors = [...scan.errors]
  if (compactSpace(scan.plain) !== compactSpace(sentence)) {
    errors.push('去掉标记后必须与原句逐字一致')
  }
  return [...new Set(errors)]
}

export interface ReadingWordMark {
  text: string
  stress: boolean
  weak: boolean
  after?: ReadingSoundType
  pauseAfter?: 'short' | 'long'
}

/**
 * 把 `reading` 的标记落到 `plainWordsOf` 的逐词下标上：
 * `**…**` → stress、`~~…~~` → weak、`‿` → after: link、`(t)` → after: unreleased、` / ` → pauseAfter: short。
 * 结果长度 = `plainWordsOf(去掉标记后的文本).length`；校验通过时应等于 words.length。
 */
export function readingWordMarks(reading: string): ReadingWordMark[] {
  const scan = scanReading(reading)
  if (scan.errors.length > 0) return []
  const tokens = plainWordsOf(scan.plain)
  const out: ReadingWordMark[] = []
  let cursor = 0
  for (const token of tokens) {
    const at = scan.plain.indexOf(token, cursor)
    if (at < 0) return []
    const slice = scan.chars.slice(at, at + token.length)
    const mark: ReadingWordMark = {
      text: token,
      stress: slice.some((c) => c.stress),
      weak: slice.some((c) => c.weak),
    }
    if (slice.some((c) => c.linkAfter)) mark.after = 'link'
    else if (slice.some((c) => c.unreleased)) mark.after = 'unreleased'
    if (slice.some((c) => c.pauseAfter)) mark.pauseAfter = 'short'
    out.push(mark)
    cursor = at + token.length
  }
  return out
}

/* ---------- study 校验 ---------- */

export function isArticleStudy(v: unknown): v is ArticleStudy {
  return (
    isRecord(v) &&
    v.schemaVersion === STUDY_SCHEMA_VERSION &&
    typeof v.pronunciation === 'string' &&
    Array.isArray(v.grammar) &&
    Array.isArray(v.lexis)
  )
}

function quoteError(quote: unknown, where: string, sentence: string): string[] {
  if (quote === undefined) return []
  if (typeof quote !== 'string' || quote.trim() === '') return [where + '.quote 必须是非空字符串']
  if (!compactSpace(sentence).includes(compactSpace(quote))) return [where + '.quote 必须是原句的逐字片段']
  return []
}

/**
 * 校验一整份 study（三个讲解块）。读法在 words 上，另见 `validateWordReading`。
 * 空数组 / 空串是合法答案 —— “有就写、没有不要硬编”不在代码里硬填。
 */
export function validateArticleStudy(v: unknown, sentence: string): string[] {
  if (!isArticleStudy(v)) return ['study 形状不对（schemaVersion: 2 且 pronunciation / grammar / lexis 齐全）']
  const errors: string[] = []
  if (typeof v.pronunciation !== 'string') errors.push('pronunciation 必须是字符串')

  for (const [i, g] of v.grammar.entries()) {
    const at = 'grammar[' + i + ']'
    if (!isRecord(g)) {
      errors.push(at + ' 不是对象')
      continue
    }
    if (typeof g.text !== 'string' || g.text.trim() === '') errors.push(at + '.text 不能为空')
    if (typeof g.note !== 'string' || g.note.trim() === '') errors.push(at + '.note 不能为空')
    if (typeof g.pattern !== 'string' || !PATTERN_SET.has(g.pattern)) {
      errors.push(at + '.pattern 必须是五大句型之一')
    }
    errors.push(...quoteError(g.quote, at, sentence))
  }

  for (const [i, l] of v.lexis.entries()) {
    const at = 'lexis[' + i + ']'
    if (!isRecord(l)) {
      errors.push(at + ' 不是对象')
      continue
    }
    if (typeof l.text !== 'string' || l.text.trim() === '') errors.push(at + '.text 不能为空')
    if (typeof l.note !== 'string' || l.note.trim() === '') errors.push(at + '.note 不能为空')
    if (typeof l.kind !== 'string' || !LEXIS_KIND_SET.has(l.kind)) {
      errors.push(at + '.kind 只能是 word / phrase')
    }
    errors.push(...quoteError(l.quote, at, sentence))
  }

  return errors
}

/**
 * 校验读法并入 words 后的字段：词与正文逐词一致；stress / pauseAfter / after 合法；
 * after 不能出现在最后一个词，也不能和 pauseAfter 同处一个词后。
 */
export function validateWordReading(
  words: ReadonlyArray<{ text: string; stress: number; pauseAfter?: unknown; after?: unknown }>,
  sentence: string,
): string[] {
  const tokens = plainWordsOf(sentence)
  const errors: string[] = []
  if (words.length !== tokens.length) return ['words 条数 ' + words.length + ' 与正文词数 ' + tokens.length + ' 对不上']
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    const at = 'words[' + i + ']'
    if (w.text !== tokens[i]) errors.push(at + '.text 与正文对不上')
    if (w.stress !== 1 && w.stress !== 0 && w.stress !== -1) errors.push(at + '.stress 必须是 1 / -1 / 0')
    if (w.pauseAfter !== undefined && w.pauseAfter !== 'short' && w.pauseAfter !== 'long') {
      errors.push(at + '.pauseAfter 只能是 short / long')
    }
    if (w.after !== undefined) {
      if (i === words.length - 1) errors.push(at + '.after 不能出现在最后一个词')
      if (w.pauseAfter !== undefined) errors.push(at + '.after 和 pauseAfter 不能同时出现')
      const type = isRecord(w.after) ? w.after.type : undefined
      if (typeof type !== 'string' || !(READING_SOUND_TYPES as readonly string[]).includes(type)) {
        errors.push(at + '.after.type 不在音变类型里')
      }
    }
  }
  return errors
}

export type { LexisKind, SentencePattern }
