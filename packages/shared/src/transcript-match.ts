/**
 * ⭐ 内容门槛：ASR 转写是否「对得上」原文（2026-12-23 定）。
 *
 * 只判断是不是在按原文正常读，不评价发音准不准：
 *   · 小写、弯撇号、标点、连字符、多余空白都做归一化；
 *   · 词级编辑距离 / 原文词数 = WER；
 *   · WER ≤ TRANSCRIPT_MATCH_MAX_WER 就算对得上。
 * 口音、少量读错/漏词仍可过；乱发音、读别的句子 WER 会很高 → 不过。
 */
export const TRANSCRIPT_MATCH_MAX_WER = 0.2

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
  /** 词级 WER（0 起；原文为空视为 1） */
  wer: number
  referenceTokens: string[]
  transcriptTokens: string[]
}

/** 原文 vs ASR 转写 → 是否对得上；空原文永不通过。 */
export function transcriptMatchOf(reference: string, transcript: string): TranscriptMatch {
  const rt = transcriptTokensOf(reference)
  const ht = transcriptTokensOf(transcript)
  if (rt.length === 0) return { matched: false, wer: 1, referenceTokens: rt, transcriptTokens: ht }
  const wer = wordEditDistance(rt, ht) / rt.length
  return {
    matched: wer <= TRANSCRIPT_MATCH_MAX_WER,
    wer: Math.round(wer * 10000) / 10000,
    referenceTokens: rt,
    transcriptTokens: ht,
  }
}
