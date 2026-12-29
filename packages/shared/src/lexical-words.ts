import { plainWordsOf } from './tokenize'

/**
 * ⭐ **英语缩写 → 语法词**（prd §7.15，用户 2026-12-29 定）。
 *
 * `it's` 是两个词 `it` + `is`，`I'm` 是 `I` + `am`；不能把整个缩写当一个词，
 * 也不能直接删掉撇号（否则 `it's` 会变成 `its`，和独立词 `its` 混在一起）。
 *
 * ⚠️ 这是**派生的语法词层**，不改 `plainWordsOf` 的音频/评分 token 下标：
 *    一个发音单元展开出的多个语法词共享该单元的下标与词分。音频时间戳、点词播放、
 *    引擎逐词对齐仍用原 token 数，否则会切出不存在的音节并让下标整体错位。
 *
 * ⚠️ 只展开明确的英语缩写，不把普通所有格当缩写：
 *    `John's` / `O'Brien's` / `its` 保持原样；`O'Brien` 不拆。
 */

const APOSTROPHE_LIKE = /[\u2018\u2019\u201a\u201b\u02bc\uff07`´]/g

/** 一个语法词的规范形状：小写、撇号统一成 `'`、只留字母数字与词内 `'`/`-`、去首尾标点 */
export function normalizeLexicalWord(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(APOSTROPHE_LIKE, "'")
    .replace(/[^a-z0-9'-]/g, '')
    .replace(/^[-']+|[-']+$/g, '')
}

/** 不规则缩写（不能靠去掉后缀机械拆出来的那些） */
const IRREGULAR: Record<string, readonly string[]> = {
  "can't": ['can', 'not'],
  "won't": ['will', 'not'],
  "shan't": ['shall', 'not'],
  "let's": ['let', 'us'],
  /** ain't 在英语里同时可展开成 am/is/are/has not；没有上下文标音能力时采用最常见形式 */
  "ain't": ['is', 'not'],
}

/**
 * 哪些词后面的 `'s` 是 is/has（而不是名词所有格的 `'s`）。
 * 仅收不会与所有格混淆的常用缩写宿主；`everyone's` / `John's` 等一律不拆。
 */
const S_BASES = new Set([
  'it', 'he', 'she', 'that', 'there', 'here', 'what', 'who', 'where', 'when', 'why', 'how',
])

/** 哪些词后面的 `'d` 是 would/had（例如 I'd / you'd / that'd / who'd） */
const D_BASES = new Set([
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'that', 'there', 'who', 'what', 'where', 'when', 'why', 'how',
])

/** 疑问句里 `'s` 与过去分词之间可能隔一个主语代词：What's he done? */
const SUBJECT_PRONOUNS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they'])

/**
 * `'s` → has、`'d` → had 的上下文线索：后一个词是常见过去分词。
 * ⚠️ 没有 POS 标注器，这只能是保守的词表；没有命中时 `'s` 取 is、`'d` 取 would。
 *    例如 `it's good` → it is，`it's been` → it has been；`I'd like` → I would，
 *    `I'd seen` → I had seen。
 */
const PAST_PARTICIPLES = new Set([
  'been', 'become', 'begun', 'broken', 'brought', 'built', 'bought', 'caught', 'chosen',
  'come', 'done', 'driven', 'eaten', 'fallen', 'felt', 'flown', 'forgotten', 'found',
  'given', 'gone', 'got', 'had', 'heard', 'held', 'kept', 'known', 'led', 'left',
  'lost', 'made', 'meant', 'met', 'paid', 'put', 'read', 'run', 'said', 'seen',
  'sold', 'sent', 'shown', 'sat', 'slept', 'spent', 'stood', 'taken', 'told',
  'thought', 'understood', 'won', 'worn', 'written',
])

/**
 * 将一个归一化后的 token 展开为语法词（纯函数，不做 IO）。
 * `nextBare` 只用于 `'s` / `'d` 的 is/has、would/had 上下文判断。
 */
export function expandLexicalToken(bare: string, nextBare = '', afterNextBare = ''): string[] {
  if (!bare || !/[a-z]/.test(bare)) return []
  if (!bare.includes("'")) return [bare]

  const irregular = IRREGULAR[bare]
  if (irregular) return [...irregular]

  if (bare.endsWith("n't")) {
    const base = bare.slice(0, -3)
    if (base) return [base, 'not']
  }

  if (bare.endsWith("'m")) {
    const base = bare.slice(0, -2)
    if (base) return [base, 'am']
  }
  if (bare.endsWith("'re")) {
    const base = bare.slice(0, -3)
    if (base) return [base, 'are']
  }
  if (bare.endsWith("'ve")) {
    const base = bare.slice(0, -3)
    if (base) return [base, 'have']
  }
  if (bare.endsWith("'ll")) {
    const base = bare.slice(0, -3)
    if (base) return [base, 'will']
  }

  if (bare.endsWith("'s")) {
    const base = bare.slice(0, -2)
    if (S_BASES.has(base)) {
      const perfect =
        PAST_PARTICIPLES.has(nextBare) ||
        (SUBJECT_PRONOUNS.has(nextBare) && PAST_PARTICIPLES.has(afterNextBare))
      return [base, perfect ? 'has' : 'is']
    }
  }

  if (bare.endsWith("'d")) {
    const base = bare.slice(0, -2)
    if (D_BASES.has(base)) {
      return [base, nextBare === 'better' || PAST_PARTICIPLES.has(nextBare) ? 'had' : 'would']
    }
  }

  /** 其余带撇号的词（所有格 / 人名 / 固定表达）不拆 */
  return [bare]
}

/** 一个语法词出现的位置：对应 `plainWordsOf` 的哪个音频 token */
export interface LexicalWordOccurrence {
  /** 对应 `plainWordsOf(text)[tokenIndex]` —— 永远指向原发音单元 */
  tokenIndex: number
  /** 规范化后的单个语法词（例如 it's 产生 it 与 is） */
  word: string
}

/**
 * ⭐ 把一句英文拆成**语法词出现列表**（保留每个词来自哪个发音 token）。
 *
 * 注意：`plainWordsOf(text).length` 不变，变化的只是每个 token 可对应 0..N 个语法词；
 * 纯标点 / 数字（2024）返回 0 个。调用方可用 `tokenIndex` 回到逐词分数组，
 * 因此一个缩写展开出的多个词共享同一个发音单元的词分。
 */
export function lexicalWordsOf(text: string): LexicalWordOccurrence[] {
  const tokens = plainWordsOf(text)
  const bare = tokens.map((t) => normalizeLexicalWord(t))
  const out: LexicalWordOccurrence[] = []
  for (let i = 0; i < bare.length; i++) {
    for (const word of expandLexicalToken(bare[i]!, bare[i + 1] ?? '', bare[i + 2] ?? '')) {
      out.push({ tokenIndex: i, word })
    }
  }
  return out
}
