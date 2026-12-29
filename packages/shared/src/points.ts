import { alignWordScores } from './word-align'
import { plainWordsOf } from './tokenize'
import { difficultyFactorOf } from './difficulty-factor'
import type { ArticleWordItem } from './types/content'
import type { ArticleLevel } from './types/content'
import type { WordScore } from './types/api'

/**
 * ⭐ 积分 —— **只增不减的参与累积**（规格：prd §7.6a）。
 *
 * ⚠️⚠️ 它不是货币：不能花、不能扣、不能兑换，只记「我参与了多少」。
 *    所以这里没有余额 / 出账 / 兑换之类的概念，只有「这一把得多少积分」。
 *
 * ⭐ 朗读积分按**逐词得分 × 音节数 × 句子难度系数**算（prd §7.6a，用户 2026-12-30 定）：
 *    `round( Σ 单词得分 / 10 × 音节数 × 难度系数 )`。
 *    ⚠️ 必须按原句词位对齐逐词分（引擎会多读 / 少读词）。
 *    ⚠️ 公式与音节数来源只在这里实现；服务端结算 / 测试都调用这一份。
 */

/** 一个音节读满分（单词得分 100）值多少积分 —— 即公式里的 `/10`（100 × 0.1） */
export const READING_POINTS_PERFECT_SYLLABLE = 10

/** ⭐ 背单词：每个**答对**的词多少积分（答错 0；不设上限，prd §7.12） */
export const POINTS_PER_CORRECT_WORD = 2

export interface ReadingPointsAward {
  /** 这一把确认后得到的积分（0 = 0 分 / 算不出来） */
  earned: number
  /** 这一句的难度系数（用于解释快照与单测） */
  factor: number
  /** 参与计算的词位次数（用于解释快照） */
  wordCount: number
  /** 参与计算的音节总数（用于解释快照） */
  syllableCount: number
}

export interface ReadingWordPointInput {
  /** 引擎逐词得分 0–100 */
  score: number
  /** 这个词的发音音节数（正整数） */
  syllableCount: number
}

function clampedScore(v: unknown): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, n))
}

/**
 * ⭐ 内容侧权威的**发音音节数**（`pronunciationSyllableCount`）。
 * ⚠️ 不再读引擎的 `sylls.length`，也不退回拼写分拍 `syllables.length`：
 *    同一句话换评分引擎 / mock 必须得到相同积分。老内容缺失时按 1 兜底，
 *    由内容回填脚本报告并补齐缺口。
 */
function articleSyllablesOf(word: ArticleWordItem | undefined): number {
  const n = Number(word?.pronunciationSyllableCount)
  return Number.isInteger(n) && n > 0 ? n : 1
}

/**
 * ⭐ 纯算术：Σ（单词得分 / 10 × 音节数）× 难度系数，最后取整一次。
 *    `score` 夹到 0–100；音节数非正 / 非数字的项跳过。
 */
export function readingPointsOfWords(
  words: readonly ReadingWordPointInput[],
  factor = 1,
): ReadingPointsAward {
  let weighted = 0
  let wordCount = 0
  let syllableCount = 0
  for (const w of Array.isArray(words) ? words : []) {
    const score = clampedScore(w?.score)
    const syllables = Number(w?.syllableCount)
    if (!Number.isFinite(syllables) || syllables <= 0) continue
    const n = Math.floor(syllables)
    weighted += (score / 10) * n
    wordCount += 1
    syllableCount += n
  }
  const applied = Number.isFinite(factor) && factor >= 0 ? factor : 1
  return {
    earned: Math.max(0, Math.round(weighted * applied)),
    factor: applied,
    wordCount,
    syllableCount,
  }
}

/**
 * ⭐ **一次朗读确认得多少积分**（用户 2026-12-30 定）：
 *   `round( Σ 单词得分/10 × 音节数 × 难度系数 )` —— 每一次确认的提测都给，
 *   不分新句 / 重读 / 是否破前高；难度系数缺失按 A1=0.55。
 *
 * 计算前对齐原句词位：漏读 / 未匹配的词贡献 0、引擎插入 / 多读词忽略；
 * 音节数只取内容词表的 `pronunciationSyllableCount`（内容流水线按发音词典固化）；
 * 缺失时为 1。删除引擎逐词分以及内容词表缺失词条，都走同一个确定性兜底。
 *
 * ⚠️ 0 分 = 0 积分、无保底（乘法公式天然处理）。
 * ⚠️ 没有逐词分（老数据 / 无引擎词表）时：按原句各词的音节数 × 句子得分/10
 *    做兜底，保证已确认的朗读仍有积分；有逐词分但全漏读则得 0，不兜底。
 */
export function readingPointsOf(input: {
  /** 引擎给的句级得分（0–100）—— 只用于「没有逐词分」的兜底与审计 */
  score: number
  refText?: string | null
  articleWords?: readonly ArticleWordItem[] | null
  wordScores?: readonly WordScore[] | null
  /** 句子难度；缺失/无法识别按 A1=0.55 兜底 */
  difficulty?: ArticleLevel | string | null
}): ReadingPointsAward {
  const score = clampedScore(input.score)
  const factor = difficultyFactorOf(input.difficulty)
  const refText = String(input.refText ?? '')
  const tokens = plainWordsOf(refText)
  const wordScores = Array.isArray(input.wordScores) ? input.wordScores : []
  const articleWords = Array.isArray(input.articleWords) ? input.articleWords : []
  const articleAt = (i: number) => (articleWords.length === tokens.length ? articleWords[i] : undefined)

  /** 有逐词分：按原句词位对齐后逐词算；漏读 / 未匹配不贡献，多读词忽略 */
  if (tokens.length > 0 && wordScores.length > 0) {
    const aligned = alignWordScores(
      refText,
      wordScores.map((w) => String(w?.word ?? '')),
    )
    const words: ReadingWordPointInput[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i] ?? ''
      if (!/[A-Za-z]/.test(token)) continue
      const j = aligned[i]
      if (j === null || j === undefined) continue
      const scored = wordScores[j]
      if (!scored || scored.dp === 'omission') continue
      words.push({
        score: Number(scored.score),
        syllableCount: articleSyllablesOf(articleAt(i)),
      })
    }
    return readingPointsOfWords(words, factor)
  }

  /** 没有逐词分：用原句词位 + 句子得分兜底（音节数同样取内容词表，缺省 1） */
  if (tokens.length > 0) {
    const words: ReadingWordPointInput[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i] ?? ''
      if (!/[A-Za-z]/.test(token)) continue
      words.push({ score, syllableCount: articleSyllablesOf(articleAt(i)) })
    }
    return readingPointsOfWords(words, factor)
  }

  /** 连原文都没有的极端兜底：按 1 个音节估 */
  if (score <= 0) return { earned: 0, factor, wordCount: 0, syllableCount: 0 }
  return readingPointsOfWords([{ score, syllableCount: 1 }], factor)
}

/**
 * ⭐ **一场复习得多少积分**（用户 2026-12-23 定）：
 *   每个答对的词 `POINTS_PER_CORRECT_WORD`（2）分，答错 0；按词数算，不按正确率，不设上限。
 *   —— 愿意加 100 个词进来复习正是鼓励的行为，多答对多拿。
 */
export function vocabReviewPointsOf(input: { correctWords: number }): number {
  const correct = Math.max(0, Math.floor(Number(input.correctWords) || 0))
  return correct * POINTS_PER_CORRECT_WORD
}
