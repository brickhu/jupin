/**
 * ⭐ 内容门槛：ASR 转写是否「对得上」原文（2026-12-24 定）。
 *
 * 只判断是不是在按原文正常读，不评价发音准不准：
 *   · 小写、弯撇号、标点、连字符、多余空白、非英文字符不做要求；
 *   · 归一化后的英文词 / 数字序列做词级对齐，换词 / 漏词 / 多词都算错词；
 *   · **相同单词错多次只算 1 个错词**（按词面去重）；
 *   · `允许错词数 = clamp(floor(原文词数 × 15%), 1, 10)`：下限 1 个词、上限 10 个词；
 *   · 去重错词数 ≤ 允许错词数算对得上；超过算对不上，由调用方按 READING_MISMATCH 拒绝。
 *   · WER 只记录作日志诊断，不再决定门槛（短句下限 1 个词时 WER 可能 >15% 仍通过）。
 */
export const TRANSCRIPT_MATCH_MAX_WER = 0.15
/** 容忍错词数下限：短句也至少容 1 个错词 */
export const TRANSCRIPT_MATCH_MIN_ERRORS = 1
/** 容忍错词数上限：长句也不超过 10 个错词 */
export const TRANSCRIPT_MATCH_MAX_ERRORS = 10

/** 归一化成词：`Don't stop—it's 2026.` → ['dont','stop','its','2026'] */
export function transcriptTokensOf(text: string): string[] {
  const norm = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return norm ? norm.split(/\s+/) : []
}

function wordEditDistance(a: readonly string[], b: readonly string[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1)
    cur[0] = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1, // 漏了一个词
        cur[j - 1]! + 1, // 多了一个词
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), // 换了一个词
      )
    }
    prev = cur
  }
  return prev[b.length] ?? 0
}

export interface TranscriptMatch {
  matched: boolean
  /** 词级 WER（编辑距离 ÷ 原文词数；只作日志诊断，不是门槛） */
  wer: number
  /** 去重后的错词（换词 / 漏词记原词，多读记听到的词；同词只出现一次） */
  wrongWords: string[]
  /** 本次允许的错词数 = clamp(floor(原文词数 × 15%), 1, 10)；原文为空 → 0 */
  allowedErrors: number
  referenceTokens: string[]
  transcriptTokens: string[]
}

/**
 * ⭐ 允许的错词数：`clamp(floor(原文词数 × 15%), 1, 10)`。
 * 0 个词（空原文）没有可对的词 → 0，交给 matched 的空原文守卫直接拒绝。
 */
export function allowedWrongWordsOf(referenceWordCount: number): number {
  const n = Math.max(0, Math.floor(Number(referenceWordCount) || 0))
  if (n === 0) return 0
  /** +1e-9 避免 20×0.15 这类乘积浮点略低于整数 */
  const byRatio = Math.floor(n * TRANSCRIPT_MATCH_MAX_WER + 1e-9)
  return Math.min(TRANSCRIPT_MATCH_MAX_ERRORS, Math.max(TRANSCRIPT_MATCH_MIN_ERRORS, byRatio))
}

/**
 * ⭐ 去重后的错词表：换词 / 漏词记原词（reference），多读记听到的词（heard）；
 * 相同单词出现多次只保留一次（例如两处 `the` 都读错 → 1 个错词；多读多个 `hello` → 1 个错词）。
 */
export function wrongWordsOf(reference: string, transcript: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const op of wordMismatches(reference, transcript)) {
    const word = op.kind === 'insert' ? op.heard : op.reference
    if (!word || seen.has(word)) continue
    seen.add(word)
    words.push(word)
  }
  return words
}

/** 原文 vs ASR 转写 → 是否对得上（去重错词数 ≤ 允许错词数）；空原文 / 空转写永不通过。 */
export function transcriptMatchOf(reference: string, transcript: string): TranscriptMatch {
  const rt = transcriptTokensOf(reference)
  const ht = transcriptTokensOf(transcript)
  const edits = wordEditDistance(rt, ht)
  const wer = rt.length === 0 ? 1 : edits / rt.length
  const allowedErrors = allowedWrongWordsOf(rt.length)
  const wrongWords = rt.length === 0 || ht.length === 0 ? [] : wrongWordsOf(reference, transcript)
  return {
    /** 空转写不算「错 0 个词」：没有可对齐的转写永远不通过（ASR 空转写在调用方已归 unknown） */
    matched: rt.length > 0 && ht.length > 0 && wrongWords.length <= allowedErrors,
    wer: Math.round(wer * 10000) / 10000,
    wrongWords,
    allowedErrors,
    referenceTokens: rt,
    transcriptTokens: ht,
  }
}


export interface WordMismatchOp {
  kind: 'replace' | 'delete' | 'insert'
  /** 原文词（delete / replace） */
  reference?: string
  /** ASR 听到的词（replace / insert） */
  heard?: string
}

/** 词级对齐 → 非 equal 的操作（给弹窗列出「原词 → 听成什么」） */
export function wordMismatches(reference: string, transcript: string): WordMismatchOp[] {
  const a = transcriptTokensOf(reference)
  const b = transcriptTokensOf(transcript)
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j <= b.length; j++) dp[0]![j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i]![j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1]![j - 1]!
          : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i - 1]![j]!, dp[i]![j - 1]!)
    }
  }
  const rev: WordMismatchOp[] = []
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      i--
      j--
    } else if (i > 0 && j > 0 && dp[i]![j] === dp[i - 1]![j - 1]! + 1) {
      rev.push({ kind: 'replace', reference: a[i - 1]!, heard: b[j - 1]! })
      i--
      j--
    } else if (i > 0 && dp[i]![j] === dp[i - 1]![j]! + 1) {
      rev.push({ kind: 'delete', reference: a[i - 1]! })
      i--
    } else {
      rev.push({ kind: 'insert', heard: b[j - 1]! })
      j--
    }
  }
  return rev.reverse()
}

/**
 * 弹窗正文：`the 你发成了de`；多个用换行。最多 5 条，避免塞满 failReason。
 */
export function wordMismatchContent(reference: string, transcript: string, maxItems = 5): string {
  const ops = wordMismatches(reference, transcript)
  const lines = ops.slice(0, maxItems).map((o) => {
    if (o.kind === 'replace') return `${o.reference} 你发成了${o.heard}`
    if (o.kind === 'delete') return `${o.reference} 没读出来`
    return `多读了 ${o.heard}`
  })
  const extra = ops.length > maxItems ? `\n…另有 ${ops.length - maxItems} 处` : ''
  return (lines.join('\n') || '和原文对不上') + extra
}
