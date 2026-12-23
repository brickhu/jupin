/**
 * ⭐ 内容门槛：ASR 转写是否「对得上」原文（2026-12-24 定）。
 *
 * 只判断是不是在按原文正常读，不评价发音准不准：
 *   · 小写、弯撇号、标点、连字符、多余空白、非英文字符不做要求；
 *   · 归一化后的英文词 / 数字序列按**词级 WER** 比较：换词 / 漏词 / 多词都计入编辑距离；
 *   · **WER ≤ 15% 算对得上**（容错率 15%，不给「每个词都必须读准」的门槛）；
 *   · WER > 15% 算对不上，由调用方按 READING_MISMATCH 拒绝。
 */
export const TRANSCRIPT_MATCH_MAX_WER = 0.15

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
  /** 词级 WER（编辑距离 ÷ 原文词数；matched 判据是 ≤ TRANSCRIPT_MATCH_MAX_WER） */
  wer: number
  referenceTokens: string[]
  transcriptTokens: string[]
}

/** 原文 vs ASR 转写 → 是否对得上（WER ≤15%）；空原文永不通过。 */
export function transcriptMatchOf(reference: string, transcript: string): TranscriptMatch {
  const rt = transcriptTokensOf(reference)
  const ht = transcriptTokensOf(transcript)
  if (rt.length === 0) return { matched: false, wer: 1, referenceTokens: rt, transcriptTokens: ht }
  const edits = wordEditDistance(rt, ht)
  const wer = edits / rt.length
  return {
    /** 加法 +1e-9 避免 3/20 这类浮点边界被误判为略大于 0.15（整数语义：3 处 ≤ 20×15%） */
    matched: edits <= rt.length * TRANSCRIPT_MATCH_MAX_WER + 1e-9,
    wer: Math.round(wer * 10000) / 10000,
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
