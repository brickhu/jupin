/**
 * ⭐ 一句话的总分（2026-12-23 定，v7）：
 *
 *   基础分 = 0.10×accuracy + 0.30×fluency + 0.60×standard
 *   final  = 0.60×基础分 + 0.40×词均
 *
 * · 基础分三维直接取讯飞句级 accuracy / fluency / standard。
 * · 词均 = 讯飞返回的 word.total_score 的算术平均（词分累计 ÷ 词数）。
 *   ⚠️ v7 不再用我们自己的 syll_score / serr_msg / gwpp 重算词分（v5/v6 的规则已撤）。
 * · 不做标准音归一化；**分数上限不保证为 100**——乘数/加权通常 <1。
 * · 旧 v4 的 wordMean/音节均/pitch 缺口扣分与完整度扣分全部退役；
 *   integrity 只在 checkValidity 做门槛（原始值 <90 拒收），不进公式。
 * · 原始分保留 **5 位小数**（给排行榜拉开并列），展示时统一 1 位。
 *
 * ⚠️ 纯函数、零依赖：这类规则最容易错在边界上，必须能在 Node 里逐条钉住
 *    （见 scoring.test.ts）。
 */
import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE } from './constants/index'

export const SCORE_WEIGHTS = {
  /** 韵律 = 讯飞 standard_score */
  standard: 0.6,
  /** 准确 = 讯飞 accuracy_score */
  accuracy: 0.1,
  /** 流利 = 讯飞 fluency_score */
  fluency: 0.3,
} as const

/** 最终分里基础分与修正词分的混合权重 */
export const SCORE_BLEND = {
  base: 0.6,
  wordMean: 0.4,
} as const

/** 讯飞**原始** integrity_score 低于此值：这次不算（不出分） */
export const COMPLETENESS_MIN = 90

/** 含 serr_msg≠0 的词：词内音节均分 <40 才整次拒收（用户 2026-12-23 定；40 整算过） */
export const SYLLABLE_ERROR_MEAN_MIN = 40

/** 判定「长停顿」的阈值（毫秒）—— 单个句子内部，词间超过它就是一次卡顿 */
const LONG_GAP_MS = 400

export interface ScorableWord {
  /** 讯飞 word.total_score（v7 直接使用，不再自己算） */
  score: number
  /** 增漏信息；仅诊断 / 完整度兜底，不再拿来改词分 */
  dp?: 'normal' | 'omission' | 'insertion' | 'repetition' | 'mispronunciation'
  /** 音节明细；score 进旧诊断字段 syllableMean，err≠0 用于强门槛 */
  sylls?: { score: number; err?: number }[]
}

export interface SentenceSignals {
  /** 引擎的句子级四维 */
  accuracy?: number
  fluency?: number
  standard?: number
  integrity?: number
  /** 旧字段（仅诊断）：原始 syll_score 平均；不进总分 */
  syllableMean?: number
  /** 旧字段（仅诊断）：用户与标准音的 pitch 相似度；不进总分 */
  pitch?: number
  /**
   * 词均（0–100）的显式覆盖。
   * ⚠️ 误漏读修复后，被修复的词不进入词均分母 —— 由调用方传修复后的均值。
   */
  wordMean?: number
  /** 旧诊断字段：音节级检错率 0..1（不进总分） */
  syllableErrorRate?: number
  /** 旧诊断字段：词间长停顿的**次数** */
  longGapCount?: number
  /** 旧诊断字段：最长的一次词间停顿（毫秒） */
  longestGapMs?: number
  /** 参考文本的词数 —— 只用于绿词率 / 完整度兜底（词均按返回词数平均） */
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
  /** 三个基础项，各自 0–100（讯飞原始句级分） */
  standard: number
  accuracy: number
  fluency: number
  /** 词均（0–100）= 讯飞原始词分平均 —— 最终分 40% 用的就是它 */
  wordMean: number
  /** 旧字段（仅诊断）：原始音节均分 / pitch 相似度，不进 v7 总分 */
  syllableMean: number
  pitch: number
  /** 讯飞原始 integrity_score（0–100）；只在 checkValidity 当门槛 */
  completeness: number
  /** 旧版「词汇」字段：等于 wordMean，保留给历史调用方 */
  vocabulary: number
  /** 口径版本；新记录是 v7，老记录可能为 v6 / v5 / v4 或没有 */
  version?: 'v4' | 'v5' | 'v6' | 'v7'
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

  const scores = words.map((w) => (Number.isFinite(w.score) ? clamp100(w.score) : 0))
  /** 词均 = 讯飞原始 word.total_score 累计 ÷ 词数（不再按音节/音素二次算） */
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length
  /** 绿词率的分母沿用参考词数（诊断排序用；旧字段保留） */
  const wordCount = signals.referenceWordCount && signals.referenceWordCount > 0
    ? signals.referenceWordCount
    : words.length
  const green = scores.filter((v) => v >= WORD_GREEN_LINE).length
  const greenRatio = green / wordCount

  const wordMean = clamp100(signals.wordMean ?? mean)
  const syllScores = words.flatMap((w) => (w.sylls ?? []).map((s) => s.score)).filter(Number.isFinite)
  const syllableMean = clamp100(
    signals.syllableMean ?? (syllScores.length ? syllScores.reduce((a, b) => a + b, 0) / syllScores.length : 100),
  )

  /** 三个基础项：缺标准度时退回准确度（老引擎/mock 没有韵律分），缺项用词均兜底 */
  const standard = clamp100(signals.standard ?? signals.accuracy ?? mean)
  const accuracy = clamp100(signals.accuracy ?? mean)
  const fluency = clamp100(signals.fluency ?? mean)
  const pitch = clamp100(signals.pitch ?? 100)

  /** 完整度：原始讯飞 integrity_score；只有 checkValidity 门槛用它，不进公式 */
  const readWords = words.filter((w) => w.dp !== 'omission').length
  const referenceWords = signals.referenceWordCount && signals.referenceWordCount > 0
    ? signals.referenceWordCount
    : words.length
  const coverage = referenceWords > 0 ? readWords / referenceWords : 1
  const completeness = clamp100(signals.integrity ?? coverage * 100)

  const base = clamp100(
    SCORE_WEIGHTS.standard * standard +
      SCORE_WEIGHTS.accuracy * accuracy +
      SCORE_WEIGHTS.fluency * fluency,
  )
  const score = clamp100(base * SCORE_BLEND.base + wordMean * SCORE_BLEND.wordMean)

  return {
    score: round5(score),
    standard: round1(standard),
    accuracy: round1(accuracy),
    fluency: round1(fluency),
    wordMean: round5(wordMean),
    syllableMean: round1(syllableMean),
    pitch: round1(pitch),
    vocabulary: round5(wordMean),
    completeness: round1(completeness),
    version: 'v7',
    /** ⭐ 最差的那个词 —— **只给诊断用**，不参与加权 */
    weakness: round1(Math.min(...scores)),
    /** ⭐ 读准率（绿词占比）—— 只给并列排序/展示用 */
    wordCorrect: round1(greenRatio * 100),
    gates: [],
  }
}

/**
 * ⭐⭐ **有效性判定**（2026-12-23 定，v7 后强门槛，不改分公式）—— 打分之前拦：
 *   · 没有词级数据 ⇒ CONTENT_MISMATCH；
 *   · 讯飞**原始** integrity_score <90 ⇒ INCOMPLETE_READING（原始值，不用复核后的抬高值）；
 *   · 词块级任何 `word.dp_message != normal`（漏读/增读/回读/替换）⇒ PRONUNCIATION_ERROR；
 *   · 词内存在 `syll.serr_msg != 0` 时，看**该词所有音节的均分**：
 *     mean < 40 ⇒ PRONUNCIATION_ERROR；mean ≥ 40（含正好40）放过（用户 2026-12-23 定）。
 *     以上均不出分、不落 submissions、不上榜。
 *   · 引擎侧 is_rejected / except_info ≠0 更早抛，见 engines/xfyun.ts（句子级错误）。
 *   句级三维分低（没报错标记）不走这里 —— 低分 ≠ 错误。
 */
export type InvalidCode = 'CONTENT_MISMATCH' | 'INCOMPLETE_READING' | 'PRONUNCIATION_ERROR' | 'READING_MISMATCH'

/** 给前端弹窗看的「具体报错」素材（词 / 音节都带原词，不暴露内部错误码） */
export interface InvalidDetailWord {
  word?: string
  dp?: ScorableWord['dp']
  sylls?: { text?: string; score: number; err?: number }[]
}

const WORD_ERROR_LABEL: Record<string, string> = {
  omission: '漏读',
  insertion: '增读',
  repetition: '回读',
  mispronunciation: '读错',
}

/**
 * 把触发强门槛的项写成一句人话：`漏读 prolonged；问题音节 sophistication · s ih（52 分）`。
 * 只说**真正拦下这次提交的项** —— 含 serr_msg 但词内音节均分≥40 的放过项不列。
 */
export function pronunciationErrorSummary(words: readonly InvalidDetailWord[], maxItems = 4): string {
  const groups: string[] = []
  for (const dp of ['omission', 'insertion', 'repetition', 'mispronunciation'] as const) {
    const names = Array.from(
      new Set(
        words
          .filter((w) => w.dp === dp)
          .map((w, i) => String(w.word ?? '').trim() || `第 ${i + 1} 个词`),
      ),
    )
    if (names.length > 0) {
      const shown = names.slice(0, maxItems).join('、')
      groups.push(`${WORD_ERROR_LABEL[dp]}：${shown}${names.length > maxItems ? ` 等 ${names.length} 个` : ''}`)
    }
  }
  const lowWords: string[] = []
  for (const w of words) {
    const sylls = w.sylls ?? []
    if (!sylls.some((s) => (s.err ?? 0) !== 0)) continue
    const mean = sylls.reduce((sum, s) => sum + (Number.isFinite(s.score) ? s.score : 0), 0) / sylls.length
    if (mean >= 40) continue
    const word = String(w.word ?? '').trim() || '未识别词'
    const errTexts = sylls
      .filter((s) => (s.err ?? 0) !== 0)
      .map((s) => String(s.text ?? '').trim())
      .filter(Boolean)
    lowWords.push(`${word}（音节均分 ${Math.round(mean)}${errTexts.length ? '，' + errTexts.join('、') : ''}）`)
  }
  if (lowWords.length > 0) {
    const shown = lowWords.slice(0, maxItems).join('、')
    groups.push(`问题音节：${shown}${lowWords.length > maxItems ? ` 等 ${lowWords.length} 个` : ''}`)
  }
  return groups.join('；')
}

export function checkValidity(words: ScorableWord[], signals: SentenceSignals = {}): InvalidCode | null {
  if (words.length === 0) return 'CONTENT_MISMATCH'
  const complete = signals.integrity === undefined ? 100 : signals.integrity
  if (complete < COMPLETENESS_MIN) return 'INCOMPLETE_READING'
  if (words.some((w) => (w.dp ?? 'normal') !== 'normal')) return 'PRONUNCIATION_ERROR'
  for (const w of words) {
    const sylls = w.sylls ?? []
    if (!sylls.some((s) => (s.err ?? 0) !== 0)) continue
    const mean = sylls.reduce((sum, s) => sum + (Number.isFinite(s.score) ? s.score : 0), 0) / sylls.length
    if (mean < SYLLABLE_ERROR_MEAN_MIN) return 'PRONUNCIATION_ERROR'
  }
  return null
}

/** 根据无效码 + 引擎证据，生成给前端弹窗显示的那句话（具体到词 / 音节 / 完整度）。 */
export function invalidMessageOf(
  code: InvalidCode,
  words: readonly InvalidDetailWord[] = [],
  signals: SentenceSignals = {},
): string {
  if (code === 'INCOMPLETE_READING') {
    const v = Number(signals.integrity)
    return Number.isFinite(v)
      ? `这次读得不够完整（完整度 ${v.toFixed(1)}，需要至少 ${COMPLETENESS_MIN}），请把整句读完再提交`
      : '这次读得不够完整，请把整句读完再提交'
  }
  if (code === 'PRONUNCIATION_ERROR') {
    const detail = pronunciationErrorSummary(words)
    return detail ? `这次没有通过：${detail}。修正后再来挑战` : '这次有读错或漏读，修正后再来挑战'
  }
  if (code === 'READING_MISMATCH') return '部分单词没读对，请对照原文重读'
  return '这次没听清你读的是这句，对照原文重读'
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
 *   perfect 绿  = 85–100
 *   ok      无色 = 60–84.99
 *   partial 黄  = 40–59.99
 *   bad     红  = <40
 *
 * ⚠️ 判据放在 shared：结果屏与「我的挑战」列表必须同一套颜色。
 * ⚠️ 比的是**原始分**，不是显示用的 1 位小数。
 */
export type WordLevel = 'perfect' | 'ok' | 'partial' | 'bad'

export function wordLevel(score: number): WordLevel {
  if (!Number.isFinite(score) || score < WORD_RED_LINE) return 'bad'
  if (score < WORD_YELLOW_LINE) return 'partial'
  if (score < WORD_GREEN_LINE) return 'ok'
  return 'perfect'
}


export function sentenceScore(words: ScorableWord[], signals: SentenceSignals = {}): number | null {
  return scoreSentence(words, signals)?.score ?? null
}
