/**
 * ⭐ 难度硬特征 —— 代码先算客观事实，再给模型一个**只能在里面选**的档位区间。
 *
 * 产物不是用户可见的分数，而是：
 *   · 词频档（ECDICT：BNC/COCA 词频 + Oxford + 考试 tag 做保守上限；屈折形先归并）；
 *   · 句法/长度档（词数、句数、平均句长、从句引导词/关系词、标点）；
 *   · 发音档（CMU 发音词典：音节数、难音/辅音丛、齿龈/舌齿擦音密度）；
 *   · 综合基线 + 允许模型选择的 [min,max] 档位（±1，但单维硬底不能越过）。
 *
 * ⚠️ 这里的算法是一套可解释的初版硬规则，阈值可校准；不要把它当语言学绝对真值。
 *    关键是：模型不能再脱离这些事实随便给 C2，也不允许把长难句判成 A1。
 * ⚠️ 测验注入 lookup，不要在单测里依赖本机 `.cache/ecdict.json`。
 */
import { CEFR_LEVELS, plainWordsOf, splitWordPunctuation, wordCountOf } from '@jushuo/shared'
import type { ArticleLevel } from '@jushuo/shared'
import { dictionary as cmu } from 'cmu-pronouncing-dictionary'

import { dictLookup } from './ecdict'

/** 与 word-info 的功能词一致：代词 / 冠词 / 介词 / 连词 / 助动词等不参与词汇难度。 */
const FUNCTION_WORDS = new Set(
  (
    'a an the of to and or but is are was were be been am it its that this these those at by in on ' +
    'for with from as not no nor so than then there when what which who whom whose how do does did ' +
    'done has have had will would can could may might must shall should i me my we our you your he ' +
    'she him his her they them their us into over under out up down off if because while until since ' +
    'though although whereas'
  ).split(/\s+/),
)

/** 只数结构明显的关系词/从属连词；不把作限定词的 that 也算进去。 */
const SUBORDINATORS = new Set(
  'because although though while whereas unless until since if whether which who whom whose where when'.split(' '),
)

const VOWELS = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW'])
const HARD_PHONEMES = new Set(['TH', 'DH', 'V', 'ZH'])
const SIBILANTS = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH'])

export interface DifficultyWordInfo {
  token: string
  lemma: string
  /** 0=A1 … 5=C2 */
  band: number
  /** min(BNC, COCA)，越小越常用；null = 缺少词频 */
  rank: number | null
}

export interface DifficultyFeatures {
  vocabularyLevel: number
  syntaxLevel: number
  pronunciationLevel: number
  baseLevel: number
  minLevel: number
  maxLevel: number
  minLabel: ArticleLevel
  maxLabel: ArticleLevel
  baseLabel: ArticleLevel
  vocabularyLabel: ArticleLevel
  syntaxLabel: ArticleLevel
  pronunciationLabel: ArticleLevel
  words: number
  contentWords: number
  sentences: number
  avgSentenceWords: number
  subordinators: string[]
  punctuation: { commas: number; semicolons: number; colons: number; dashes: number }
  /** 词频档 ≥1 的实词，按 band 高→rank 小排序（给模型作为可引用证据） */
  notableWords: DifficultyWordInfo[]
  /** 词频档 ≥3 的实词（用来解释为何词汇档被抬高） */
  hardWords: DifficultyWordInfo[]
  avgSyllables: number
  maxSyllables: number
  pronunciationHardShare: number
  sibilantDensity: number
}

export type WordLookup = (word: string) => ReturnType<typeof dictLookup>

function labelOf(rank: number): ArticleLevel {
  return CEFR_LEVELS[Math.max(0, Math.min(CEFR_LEVELS.length - 1, rank))] as ArticleLevel
}

function normalizeWord(raw: string): string {
  return raw.toLowerCase().replace(/’/g, "'").replace(/[^a-z'-]/g, '')
}

function lookupBand(
  word: string,
  lookup: WordLookup,
): { found: boolean; lemma: string; band: number; rank: number | null } {
  const info = lookup(word)
  if ('found' in info && info.found === false) {
    return { found: false, lemma: word, band: 5, rank: null }
  }
  const d = info as Exclude<ReturnType<WordLookup>, { query: string; found: false }>
  const ranks = [Number(d.bnc) || 0, Number(d.frq) || 0].filter((n) => n > 0)
  const rank = ranks.length > 0 ? Math.min(...ranks) : null
  let band =
    rank === null ? 5 : rank <= 600 ? 0 : rank <= 1500 ? 1 : rank <= 3000 ? 2 : rank <= 5000 ? 3 : rank <= 10000 ? 4 : 5
  const tags = String(d.tag ?? '').split(/\s+/)
  if (tags.includes('zk')) band = Math.min(band, 1)
  if (tags.includes('gk')) band = Math.min(band, 2)
  if (tags.includes('cet4')) band = Math.min(band, 3)
  if (['cet6', 'ky', 'toefl', 'ielts'].some((t) => tags.includes(t))) band = Math.min(band, 4)
  if (String(d.oxford ?? '') === '1') band = Math.min(band, 3)
  return { found: true, lemma: d.word || word, band, rank }
}

function phonesOf(word: string): { syllables: number; hard: boolean; sibilants: number; total: number } | null {
  const key = normalizeWord(word)
  if (key === '') return null
  const arpa = (cmu as Record<string, string>)[key]
  if (arpa === undefined) return null
  const bases = arpa
    .trim()
    .split(/\s+/)
    .map((p) => p.replace(/[0-2]$/, ''))
  if (bases.length === 0) return null
  const syllables = bases.filter((p) => VOWELS.has(p)).length
  let run = 0
  let maxRun = 0
  for (const p of bases) {
    if (VOWELS.has(p)) run = 0
    else {
      run++
      maxRun = Math.max(maxRun, run)
    }
  }
  return {
    syllables,
    hard: bases.some((p) => HARD_PHONEMES.has(p)) || maxRun >= 3,
    sibilants: bases.filter((p) => SIBILANTS.has(p)).length,
    total: bases.length,
  }
}

/**
 * 正文 → 客观特征 + 允许难度区间。
 * ⚠️ 中文正文不是最终英文，调用方不应在翻译前用它算难度（gradeArticles 在得到 finalText 后重算并校验）。
 */
export function analyzeDifficulty(text: string, lookup: WordLookup = dictLookup): DifficultyFeatures {
  const tokens = plainWordsOf(text)
  const words = wordCountOf(text)
  const sentences = Math.max(1, (text.match(/[.!?]+(?=\s|$)/g) ?? []).length)
  const subordinators: string[] = []
  const wordBands: number[] = []
  const notableByWord = new Map<string, DifficultyWordInfo>()
  let contentWords = 0
  let hardWordCount = 0
  let sibilants = 0
  let phoneTotal = 0
  let syllableTotal = 0
  let syllableWords = 0
  let maxSyllables = 0

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    const part = splitWordPunctuation(token)
    if (!/[A-Za-z]/.test(part.word)) continue
    const word = normalizeWord(part.word)
    if (word === '' || FUNCTION_WORDS.has(word)) continue
    if (SUBORDINATORS.has(word)) subordinators.push(word)

    const looked = lookupBand(word, lookup)
    /** 句中大写且词典查不到 = 人名/专名，不能当生僻词把难度顶上去；句首词保守按实词算。 */
    if (!looked.found && /^[A-Z]/.test(part.word) && i > 0) continue
    contentWords++
    wordBands.push(looked.band)
    const phones = phonesOf(word)
    if (phones) {
      syllableTotal += phones.syllables
      syllableWords++
      maxSyllables = Math.max(maxSyllables, phones.syllables)
      if (phones.hard) hardWordCount++
      sibilants += phones.sibilants
      phoneTotal += phones.total
    }
    if (looked.band >= 1) {
      const prev = notableByWord.get(looked.lemma)
      if (!prev || looked.band > prev.band) {
        notableByWord.set(looked.lemma, {
          token: part.word.toLowerCase().replace(/’/g, "'"),
          lemma: looked.lemma,
          band: looked.band,
          rank: looked.rank,
        })
      }
    }
  }

  const sorted = [...wordBands].sort((a, b) => a - b)
  const p75 = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.75)]! : 0
  const maxBand = sorted.length ? sorted[sorted.length - 1]! : 0
  /** 单个超纲词最多把词汇档往上带一档（与 2026-09 的旧口径一致）。 */
  const vocabularyLevel = maxBand >= p75 + 2 ? Math.min(5, p75 + 1) : p75

  const commas = (text.match(/,/g) ?? []).length
  const semicolons = (text.match(/;/g) ?? []).length
  const colons = (text.match(/:/g) ?? []).length
  const dashes = (text.match(/—|–|--/g) ?? []).length
  const structural = semicolons + colons + dashes
  const avgSentenceWords = words / sentences
  let syntaxLevel = 0
  if (avgSentenceWords > 7 || subordinators.length >= 1) syntaxLevel = 1
  if (avgSentenceWords > 12 || subordinators.length >= 2 || commas >= 2) syntaxLevel = 2
  if (avgSentenceWords > 18 || subordinators.length >= 3 || (subordinators.length >= 1 && commas >= 3)) syntaxLevel = 3
  if (avgSentenceWords > 25 || subordinators.length >= 4 || (subordinators.length >= 2 && commas >= 4)) syntaxLevel = 4
  if (avgSentenceWords > 33 || subordinators.length >= 5) syntaxLevel = 5
  if (structural >= 1) syntaxLevel = Math.max(syntaxLevel, Math.min(4, 1 + structural))

  const avgSyllables = syllableWords > 0 ? syllableTotal / syllableWords : 0
  const pronunciationHardShare = contentWords > 0 ? hardWordCount / contentWords : 0
  const sibilantDensity = phoneTotal > 0 ? sibilants / phoneTotal : 0
  let pronunciationLevel = 0
  for (const hit of [
    avgSyllables > 1.4 || maxSyllables >= 3,
    maxSyllables >= 4 || pronunciationHardShare >= 0.25,
    maxSyllables >= 5 || pronunciationHardShare >= 0.4,
    maxSyllables >= 6 || sibilantDensity >= 0.3,
    maxSyllables >= 7 || sibilantDensity >= 0.38,
  ]) {
    if (hit) pronunciationLevel++
  }

  /** 沿用旧口径的权重：词汇 5 / 发音 4 / 句法长度 1，再由硬边界兜底。 */
  const baseLevel = Math.max(
    0,
    Math.min(5, Math.round((5 * vocabularyLevel + 4 * pronunciationLevel + 1 * syntaxLevel) / 10)),
  )
  const minLevel = Math.max(0, baseLevel - 1, vocabularyLevel - 1, syntaxLevel - 1)
  const maxLevel = Math.min(5, baseLevel + 1)

  const notableWords = [...notableByWord.values()]
    .sort((a, b) => b.band - a.band || (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 8)
  return {
    vocabularyLevel,
    syntaxLevel,
    pronunciationLevel,
    baseLevel,
    minLevel,
    maxLevel,
    minLabel: labelOf(minLevel),
    maxLabel: labelOf(maxLevel),
    baseLabel: labelOf(baseLevel),
    vocabularyLabel: labelOf(vocabularyLevel),
    syntaxLabel: labelOf(syntaxLevel),
    pronunciationLabel: labelOf(pronunciationLevel),
    words,
    contentWords,
    sentences,
    avgSentenceWords,
    subordinators,
    punctuation: { commas, semicolons, colons, dashes },
    notableWords,
    hardWords: notableWords.filter((w) => w.band >= 3),
    avgSyllables,
    maxSyllables,
    pronunciationHardShare,
    sibilantDensity,
  }
}

/** 给提示词/复核提示用的硬特征摘要（包含允许区间）。 */
export function difficultyFactsText(f: DifficultyFeatures): string {
  const words = f.notableWords
    .slice(0, 5)
    .map((w) => `${w.token}(${labelOf(w.band)})`)
    .join('、')
  return (
    `硬特征：词汇 ${f.vocabularyLabel} / 句法长度 ${f.syntaxLabel} / 发音 ${f.pronunciationLabel}；` +
    `允许区间 ${f.minLabel}–${f.maxLabel}（基线 ${f.baseLabel}）；较难词：${words || '无'}`
  )
}

export interface DifficultyBasis {
  /** 模型引用的难词/短语；必须逐字出现在最终正文里（忽略大小写、首尾空白） */
  words: string[]
  /** 句法/修辞依据（自由文本，仅用于人工审核与日志） */
  syntax: string
}

function normalizeCitation(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[’]/g, "'")
}

/**
 * 校验模型给的难度证据：
 *   · `words` 里的每一项都必须逐字出现在 finalText（按词边界，不区分大小写）；
 *   · 不存在的引用直接判无效，不让“凭空引用难词”的幻觉通过。
 */
export function parseDifficultyBasis(
  raw: unknown,
  finalText: string,
): { ok: boolean; basis: DifficultyBasis; problem?: string } {
  const rawObj = (raw ?? {}) as Record<string, unknown>
  const rawWords = rawObj.words
  const basis: DifficultyBasis = {
    words: [],
    syntax: String(rawObj.syntax ?? '').trim().slice(0, 160),
  }
  if (!Array.isArray(rawWords)) return { ok: false, basis, problem: '缺少 difficultyBasis.words' }
  const text = normalizeCitation(finalText)
  for (const value of rawWords) {
    const cited = normalizeCitation(String(value ?? ''))
    if (cited === '') continue
    const escaped = cited.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (!new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`).test(text)) {
      return { ok: false, basis, problem: '引用了正文里不存在的词：' + cited }
    }
    if (!basis.words.includes(cited) && basis.words.length < 8) basis.words.push(cited)
  }
  return { ok: true, basis }
}

export function difficultyInRange(label: unknown, features: DifficultyFeatures): boolean {
  const s = typeof label === 'string' ? label.trim().toUpperCase() : ''
  const rank = (CEFR_LEVELS as readonly string[]).indexOf(s)
  return rank >= features.minLevel && rank <= features.maxLevel
}
