/**
 * ⭐ 一句话的总分（2026-12-10 定）：
 *
 *   发音 0.6  +  流利 0.2  +  词汇 0.2
 *   最后 × 完整度
 *
 * · 发音 / 流利：直接取引擎的句子级 accuracy / fluency；
 * · 词汇：所有单词分数之和 / 参考词数；
 * · 完整度：读到的词数 / 参考词数（0–100，最后当乘数）；
 * · 原始分保留 **5 位小数**（给排行榜拉开并列），展示时统一 1 位。
 *
 * ⚠️ 纯函数、零依赖：这类规则最容易错在边界上，必须能在 Node 里逐条钉住
 *    （见 scoring.test.ts）。
 */
import { WORD_GREEN_LINE, WORD_PERFECT_LINE, WORD_RED_LINE } from './constants/index'

export const SCORE_WEIGHTS = {
  /** 发音 = 引擎 accuracy_score / 有道 pronunciation */
  accuracy: 0.6,
  /** 流利 = 引擎 fluency_score / 有道 fluency */
  fluency: 0.2,
  /** 词汇 = 所有词分之和 / 参考词数 */
  vocabulary: 0.2,
} as const

/** 判定「长停顿」的阈值（毫秒）—— 单个句子内部，词间超过它就是一次卡顿 */
const LONG_GAP_MS = 400

export interface ScorableWord {
  score: number
  /** 增漏信息；拿不到时按 normal 处理 */
  dp?: 'normal' | 'omission' | 'insertion' | 'repetition' | 'mispronunciation'
}

export interface SentenceSignals {
  /** 引擎的句子级四维 */
  accuracy?: number
  fluency?: number
  standard?: number
  integrity?: number
  /** 音节级检错率 0..1（引擎没返回 syll 时为 undefined） */
  syllableErrorRate?: number
  /** 词间长停顿的**次数** */
  longGapCount?: number
  /** 最长的一次词间停顿（毫秒） */
  longestGapMs?: number
  /**
   * 参考文本的词数 —— 有道返回的 words 可能不含漏读词，
   * 必须由调用方传入参考词数，否则“少读”会被平均掉。
   */
  referenceWordCount?: number
}

/**
 * ⭐ 分项的对外形态（结果页「评分详情」用）。
 * ⚠️ 就是 ScoreBreakdown 去掉最终分 —— 客户端不需要再传一个总分回来。
 */
export type ScoreParts = Omit<ScoreBreakdown, 'score'>

export interface ScoreBreakdown {
  /** 最终分（0–100，原始值保留 5 位小数） */
  score: number
  /** 三个计分项，各自 0–100 —— 给诊断/展示用 */
  accuracy: number
  fluency: number
  vocabulary: number
  /** 完整度（0–100）—— 最后作为乘数，不是加权项 */
  completeness: number
  /** 最差的那个词 —— 只给诊断用，不参与加权 */
  weakness: number
  /** 读准率（绿词占比，0–100）—— 榜单并列时的排序键，不参与总分 */
  wordCorrect: number
  /** 被门槛压下来的原因（空数组 = 没触发） */
  gates: string[]
}

const clamp100 = (v: number): number => Math.max(0, Math.min(100, v))

/** 从词级时间戳里找词间停顿 —— 引擎不给，得自己算 */
export function speechGaps(words: { startMs: number; endMs: number }[]): {
  longGapCount: number
  longestGapMs: number
} {
  let longGapCount = 0
  let longestGapMs = 0
  for (let i = 1; i < words.length; i++) {
    const gap = (words[i] as { startMs: number }).startMs - (words[i - 1] as { endMs: number }).endMs
    if (!Number.isFinite(gap) || gap <= 0) continue
    if (gap > longestGapMs) longestGapMs = gap
    if (gap > LONG_GAP_MS) longGapCount++
  }
  return { longGapCount, longestGapMs }
}

/**
 * 算一句话的总分（含分项，便于解释）。
 *
 * @returns 词级数据为空时返回 null —— 那种情况说明这次返回没有可用数据，
 *          调用方应退回引擎总分，而不是给 0 分（0 分会被当成「读了一整句全错」）。
 */
export function scoreSentence(words: ScorableWord[], signals: SentenceSignals = {}): ScoreBreakdown | null {
  if (words.length === 0) return null

  const scores = words.map((w) => (Number.isFinite(w.score) ? w.score : 0))
  /** 词均/绿词率的分母都用参考词数；漏读词按 0 分留在分母里 */
  const wordCount = signals.referenceWordCount && signals.referenceWordCount > 0
    ? signals.referenceWordCount
    : words.length
  const mean = scores.reduce((a, b) => a + b, 0) / wordCount
  const green = scores.filter((v) => v >= WORD_GREEN_LINE).length
  const greenRatio = green / wordCount

  /**
   * 三个计分项 + 一个乘数：
   * · accuracy / fluency 直接取引擎的句子级；
   * · vocabulary 是**词分均值**（sum / 词数），不是绿词率；
   * · completeness 是**覆盖率**，最后乘到总分上。
   * 缺引擎字段时用词均值兜底，避免把「没拿到」当成 0 分。
   */
  const accuracy = clamp100(signals.accuracy ?? mean)
  const fluency = clamp100(signals.fluency ?? mean)
  const vocabulary = clamp100(mean)

  /**
   * 完整度 = 真正读到的词 / 参考词数。
   * ⚠️ 有道返回的 words 可能不包含漏读词，所以优先用调用方传的 referenceWordCount；
   *    没传时退回 words.length（讯飞会把 omission 也放进 words，且带 dp）。
   */
  const readWords = words.filter((w) => w.dp !== 'omission').length
  const referenceWords = signals.referenceWordCount && signals.referenceWordCount > 0
    ? signals.referenceWordCount
    : words.length
  const coverage = Math.max(0, Math.min(1, readWords / referenceWords))
  const completeness = clamp100(coverage * 100)

  const base = clamp100(
    SCORE_WEIGHTS.accuracy * accuracy +
      SCORE_WEIGHTS.fluency * fluency +
      SCORE_WEIGHTS.vocabulary * vocabulary,
  )
  const score = clamp100(base * coverage)

  return {
    score: round5(score),
    accuracy: round1(accuracy),
    fluency: round1(fluency),
    vocabulary: round5(vocabulary),
    completeness: round1(completeness),
    /** ⭐ 最差的那个词 —— **只给诊断用**，不参与加权 */
    weakness: round1(Math.min(...scores)),
    /** ⭐ 读准率（绿词占比）—— 只给并列排序/展示用 */
    wordCorrect: round1(greenRatio * 100),
    gates: [],
  }
}

/**
 * ⭐⭐ **有效性判定**（2026-12-04 定）—— 判「这次算不算一次朗读」，在**打分之前**。
 *
 * 判据只有一条：**完整度 < 80% 且 读准率 < 50%** ⇒ 这不是在读这句话。
 * 实测依据（docs/design/speaking-assessment.md §4.1）：
 *   参考「don't count the days, let days count!」，音频读成「don't count 你妈的 let 那一天」，
 *   讯飞 complete 57.1 / 读准 25 ⇒ 旧口径给 49 分。这类必须**不出分**。
 *
 * ⚠️ 为什么是「且」不是「或」：只用完整度会冤枉口音重的人（词没被识别 ≠ 没读），
 *    只用读准率会冤枉读得慢但读全的人。两个都低才说明读的不是这句。
 * ⚠️ 另外两种无效由**引擎侧**判：`is_rejected`（乱读/没声音）、
 *    `except_info ≠ 0`（信噪比太低），它们更早返回，见 engines/xfyun.ts。
 */
export type InvalidCode = 'CONTENT_MISMATCH'

export function checkValidity(words: ScorableWord[], signals: SentenceSignals = {}): InvalidCode | null {
  if (words.length === 0) return 'CONTENT_MISMATCH'
  const complete = signals.integrity === undefined ? 100 : signals.integrity
  const scores = words.map((w) => (Number.isFinite(w.score) ? w.score : 0))
  const greenRatio = scores.filter((v) => v >= WORD_GREEN_LINE).length / scores.length
  if (complete < 80 && greenRatio * 100 < 50) return 'CONTENT_MISMATCH'
  return null
}

/** 诊断要用的词 —— 比 ScorableWord 多几个**给人看**的字段 */
export interface DiagnosableWord extends ScorableWord {
  word: string
  badPhones?: string[]
  startMs?: number
  endMs?: number
}

/**
 * 一条诊断：**现象 + 证据 + 怎么改**。
 * ⚠️ 三条都必须有证据（哪个词 / 哪个音 / 多少毫秒）——
 *    没有证据的诊断就是鸡汤，用户第二次就不信了。
 */
export interface Diagnosis {
  code: string
  title: string
  evidence: string
  advice: string
}

/** 展示诊断的最大条数 —— 多了用户不看 */
const MAX_DIAGNOSIS = 3

/**
 * ⭐ 诊断（**规则生成，不调模型**）—— 按「影响从大到小」取前 3 条。
 *
 * ⚠️ 这里**只读已经发生的事实**（词分、dp、音素、停顿、四维分），
 *    不做任何推测。将来接 LLM 也是把这里的结果喂过去写话术，
 *    而不是让模型自己判断哪里读错了。
 */
export function diagnose(
  words: DiagnosableWord[],
  signals: SentenceSignals = {},
  parts: Pick<ScoreBreakdown, 'vocabulary' | 'accuracy'> = { vocabulary: 100, accuracy: 100 },
): Diagnosis[] {
  const out: Diagnosis[] = []
  const named = (list: DiagnosableWord[]) => list.slice(0, 3).map((w) => w.word).join('、')
  const bad = (dp: string) => words.filter((w) => w.dp === dp)

  const omissions = bad('omission')
  if (omissions.length) {
    out.push({
      code: 'OMISSION',
      title: `漏读了 ${omissions.length} 个词`,
      evidence: named(omissions),
      advice: '跟着标准音把这几个词补读一遍，先求读完再求读好',
    })
  }

  const wrong = bad('mispronunciation')
  if (wrong.length) {
    out.push({
      code: 'WRONG_WORD',
      title: `${wrong.length} 个词读成了别的词`,
      evidence: wrong.slice(0, 3).map((w) => `${w.word} ${Math.round(w.score)} 分`).join('、'),
      advice: '单独跟着音标纠这几个词，注意词尾不要吞掉',
    })
  }

  const inserted = bad('insertion')
  if (inserted.length) {
    out.push({
      code: 'INSERTION',
      title: `多读了 ${inserted.length} 个词`,
      evidence: named(inserted),
      advice: '对照原文读，不要加词',
    })
  }

  const repeated = bad('repetition')
  if (repeated.length) {
    out.push({
      code: 'REPETITION',
      title: `重复读了 ${repeated.length} 次`,
      evidence: named(repeated),
      advice: '一句读完再回读，中途卡住宁可停一下也不要重复',
    })
  }

  /** 最差的词（只在这一条里出现，不参与算分） */
  const scored = words.filter((w) => (w.dp ?? 'normal') === 'normal' && Number.isFinite(w.score))
  const worst = scored.reduce<DiagnosableWord | null>((a, b) => (a === null || b.score < a.score ? b : a), null)
  if (worst && worst.score < 60) {
    out.push({
      code: 'WORST_WORD',
      title: `「${worst.word}」最拖后腿`,
      evidence: `${Math.round(worst.score)} 分${worst.badPhones?.length ? `，读不准的音 ${worst.badPhones.map((p) => '/' + p + '/').join(' ')}` : ''}`,
      advice: '单独练这个词，听标准音跟读三遍',
    })
  }

  /**
   * ⭐ 读不准的音素 —— **不要求词分低于 60**。
   *    「the 78 分」听起来还行，但它的 /ə/ 确实不对，这才是可行动的信息。
   *    ⚠️ 同一条里最多带两个词，多了用户不看。
   */
  const withPhones = scored.filter((w) => (w.badPhones?.length ?? 0) > 0)
  if (withPhones.length) {
    out.push({
      code: 'BAD_PHONE',
      title: withPhones.length === 1 ? `「${withPhones[0]?.word}」有音读不准` : `${withPhones.length} 个词有音读不准`,
      evidence: withPhones
        .slice(0, 2)
        .map((w) => `${w.word}（${(w.badPhones ?? []).map((p) => '/' + p + '/').join(' ')}）`)
        .join('、'),
      advice: '按音标单独练这几个音，跟读时慢一点、把口型做足',
    })
  }

  /** 长停顿：要说清「在哪个词之后停的」，否则用户无从改起 */
  if ((signals.longestGapMs ?? 0) > LONG_GAP_MS) {
    let worstGap = 0
    let after = ''
    for (let i = 1; i < words.length; i++) {
      const prev = words[i - 1]
      const cur = words[i]
      if (prev?.endMs === undefined || cur?.startMs === undefined) continue
      const gap = cur.startMs - prev.endMs
      if (gap > worstGap) {
        worstGap = gap
        after = prev.word
      }
    }
    if (after) {
      out.push({
        code: 'LONG_GAP',
        title: `在「${after}」后面停了一下`,
        evidence: `停了 ${Math.round(worstGap)} 毫秒`,
        advice: '按意群停顿，词与词之间不要断开',
      })
    }
  }

  if (parts.vocabulary < 70) {
    out.push({
      code: 'LOW_VOCABULARY',
      title: '有些词读得不够准',
      evidence: `词汇 ${formatScore(parts.vocabulary)} 分`,
      advice: '先逐词跟读，把每个词的音读完整，再连成句',
    })
  }

  if (parts.accuracy < 70) {
    out.push({
      code: 'LOW_ACCURACY',
      title: '发音有硬伤',
      evidence: `准确 ${formatScore(parts.accuracy)} 分`,
      advice: '先把每个词读准，再求流利',
    })
  }

  return out.slice(0, MAX_DIAGNOSIS)
}

/**
 * ⭐ 分值一律**保留一位小数**（全站统一，展示与存储同一口径）。
 *
 * ⚠️⚠️ 为什么不是整数：这是个**排行**产品，整数分会让大量人卡在同一个分上 ——
 *    名次只能靠「谁先提交」之类与朗读无关的顺序决定，而用户看到的是
 *    「我 78 分也是第 9 名、他 78 分也是第 9 名」。一位小数把这种并列砍掉一大半。
 * ⚠️ 只在**出口**取整一次：中间过程（加权、封顶）保持全精度，
 *    否则多次 round 会累积偏差，总分和分项加起来对不上。
 */
export function round1(v: number): number {
  return Math.round(v * 10) / 10
}

/** 原始分保留 5 位小数（排行用）；展示仍走 formatScore 的 1 位 */
export function round5(v: number): number {
  return Math.round(v * 100000) / 100000
}

/**
 * ⭐ 分值的**显示**格式 —— 全站统一一位小数。
 *
 * ⚠️ 只在展示这一层用；比较、排序、入库一律用数值本身。
 * ⚠️ 拿不到分（null / NaN）时给一个短横线，而不是 0.0 ——
 *    「0.0 分」和「还不知道」是两件事。
 */
export function formatScore(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(1)
}

/** 测试/明细用：原始分显示 5 位小数 */
export function formatScore5(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(5)
}

/**
 * ⭐ 一个词该上哪一档色（四档）：
 *   perfect 绿  = 无错音，且原始分 ≥95
 *   ok      无色 = 无错音，且 85–94.99
 *   partial 黄  = 部分音素错，或 60–84.99
 *   bad     红  = <60 / 漏读 / 大部分音素错
 *
 * ⚠️ 判据放在 shared：结果屏与「我的挑战」列表必须同一套颜色。
 * ⚠️ 比的是**原始分**，不是显示用的 1 位小数。
 */
export type WordLevel = 'perfect' | 'ok' | 'partial' | 'bad'

export function wordLevel(
  score: number,
  dp?: string | null,
  badPhones?: string[],
  phoneCount?: number,
): WordLevel {
  if (!Number.isFinite(score) || score < WORD_RED_LINE) return 'bad'
  if (dp === 'omission') return 'bad'

  const bad = badPhones?.length ?? 0
  const total = Math.max(phoneCount ?? bad, bad)
  // 音素里大部分都错：这不是“部分音错”，是“完全没发准”
  if (bad > 0 && total > 0 && bad / total >= 0.6) return 'bad'

  if (dp !== undefined && dp !== null && dp !== 'normal') return 'partial'
  if (bad > 0) return 'partial'
  if (score >= WORD_PERFECT_LINE) return 'perfect'
  if (score >= WORD_GREEN_LINE) return 'ok'
  return 'partial'
}


export function sentenceScore(words: ScorableWord[], signals: SentenceSignals = {}): number | null {
  return scoreSentence(words, signals)?.score ?? null
}
