/**
 * ⭐ 内容门槛：ASR 转写是否「对得上」原文（2026-12-24 定）。
 *
 * 只判断是不是在按原文正常读，不评价发音准不准：
 *   · 归一化：小写、弯撇号、标点、连字符、多余空白；英文数词与阿拉伯数字等价
 *     （zero–twenty、整十 thirty–ninety；`05` 与 `5` 同义），错词展示仍用原词形；
 *   · 非英文内容：转写里出现非拉丁字母语言字符（中 / 日 / 韩 / 俄等）→ 直接 mismatch；
 *   · 词级对齐后：
 *       - 换词 / 漏词按原词记错；原文没有的多读词按听到的词记错；相同单词错多次只算 1 个错词；
 *       - 原文已有的词被多读出来（insert）是**重复词**（结巴 / 不流畅）：不算错词、不拒收，
 *         单独计入 repetitions 只作观察记录（暂不施加流利度修正，待实测讯飞自身是否已扣）；
 *   · `允许错词数 = min(10, floor(原文词数 × 15%))`：无下限（短句按比例不足 1 个即 0 容错）、上限 10 个词；
 *   · 去重错词数 ≤ 允许错词数、无非英文内容、非空转写 → matched；否则 mismatch。
 *   · WER 只记录作日志诊断，不再决定门槛（重复词不拒收 / 去重也会让错词数少于编辑距离）。
 */
export const TRANSCRIPT_MATCH_MAX_WER = 0.15
/** 容忍错词数上限：长句也不超过 10 个错词 */
export const TRANSCRIPT_MATCH_MAX_ERRORS = 10

/** 英文数词（单个词）→ 阿拉伯数字；只收常用基数词 0–20 与整十 */
const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
}

/**
 * 非英文语言（非拉丁字母）的 Unicode 区段：希腊 / 西里尔 / 亚美尼亚 / 希伯来 / 阿拉伯 /
 * 天城文等印度文字 / 泰 / 老挝 / 藏 / 缅甸 / 格鲁吉亚 / 韩文 / 日文假名 / 汉字等。
 * 拉丁字母（含 café 这类带变音符号的拉丁字母）、数字、标点、emoji 不算。
 */
const NON_ENGLISH_LANGUAGE_RANGES: readonly (readonly [number, number])[] = [
  [0x0370, 0x03ff],
  [0x0400, 0x052f],
  [0x0530, 0x058f],
  [0x0590, 0x05ff],
  [0x0600, 0x06ff],
  [0x0700, 0x074f],
  [0x0750, 0x077f],
  [0x0780, 0x07bf],
  [0x07c0, 0x07ff],
  [0x08a0, 0x08ff],
  [0x0900, 0x097f],
  [0x0980, 0x09ff],
  [0x0a00, 0x0aff],
  [0x0b00, 0x0bff],
  [0x0c00, 0x0cff],
  [0x0d00, 0x0dff],
  [0x0e00, 0x0eff],
  [0x0f00, 0x0fff],
  [0x1000, 0x109f],
  [0x10a0, 0x10ff],
  [0x1100, 0x11ff],
  [0x1200, 0x137f],
  [0x1780, 0x17ff],
  [0x1800, 0x18af],
  [0x1f00, 0x1fff],
  [0x2d30, 0x2d7f],
  [0x2de0, 0x2dff],
  [0x3040, 0x309f],
  [0x30a0, 0x30ff],
  [0x3100, 0x312f],
  [0x3130, 0x318f],
  [0x31f0, 0x31ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xfb50, 0xfdff],
  [0xfe70, 0xfeff],
  [0x20000, 0x2fa1f],
]

/** 归一化成词（保留原词形）：`Don't stop—it's 2026.` → ['dont','stop','its','2026'] */
export function transcriptTokensOf(text: string): string[] {
  const norm = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return norm ? norm.split(/\s+/) : []
}

/** 非英文文字片段（空串 = 全是英文 / 数字 / 标点）；NFKC 后按区段收集 */
export function nonEnglishContentOf(text: string): string {
  const chars = Array.from(String(text ?? '').normalize('NFKC'))
  let found = ''
  for (const ch of chars) {
    const cp = ch.codePointAt(0) ?? 0
    for (const [lo, hi] of NON_ENGLISH_LANGUAGE_RANGES) {
      if (cp >= lo && cp <= hi) {
        found += ch
        break
      }
    }
  }
  return found
}

/** 比较键：英文数词 → 数字、纯数字去前导 0、其余用原词（展示仍用原词形） */
function compareKeyOf(token: string): string {
  const mapped = NUMBER_WORDS[token]
  if (mapped !== undefined) return mapped
  if (/^\d+$/.test(token)) return token.replace(/^0+(?=\d)/, '')
  return token
}

function referenceKeysOf(tokens: readonly string[]): Set<string> {
  const set = new Set<string>()
  for (const t of tokens) set.add(compareKeyOf(t))
  return set
}

function wordEditDistance(a: readonly string[], b: readonly string[]): number {
  const ka = a.map(compareKeyOf)
  const kb = b.map(compareKeyOf)
  let prev = Array.from({ length: kb.length + 1 }, (_, i) => i)
  for (let i = 1; i <= ka.length; i++) {
    const cur = new Array<number>(kb.length + 1)
    cur[0] = i
    for (let j = 1; j <= kb.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1, // 漏了一个词
        cur[j - 1]! + 1, // 多了一个词
        prev[j - 1]! + (ka[i - 1] === kb[j - 1] ? 0 : 1), // 换了一个词
      )
    }
    prev = cur
  }
  return prev[kb.length] ?? 0
}

export interface TranscriptMatch {
  matched: boolean
  /** 词级 WER（编辑距离 ÷ 原文词数；只作日志诊断，不是门槛） */
  wer: number
  /** 去重后的错词（换词 / 漏词记原词，原文没有的多读记听到的词；同词只出现一次；重复词不算） */
  wrongWords: string[]
  /** 原文已有的词被多读出来的次数（每个多读词一项；不拒收、暂不改分，只记录供观察） */
  repetitions: string[]
  /** 转写里的非英文文字片段（空串 = 无）；非空直接不通过 */
  nonEnglish: string
  /** 本次允许的错词数 = min(10, floor(原文词数 × 15%))；原文为空 → 0 */
  allowedErrors: number
  referenceTokens: string[]
  transcriptTokens: string[]
}

/**
 * ⭐ 允许的错词数：`min(10, floor(原文词数 × 15%))`；无下限（短句按比例不足 1 个即 0 容错）。
 * 0 个词（空原文）没有可对的词 → 0，交给 matched 的空原文守卫直接拒绝。
 */
export function allowedWrongWordsOf(referenceWordCount: number): number {
  const n = Math.max(0, Math.floor(Number(referenceWordCount) || 0))
  if (n === 0) return 0
  /** +1e-9 避免 20×0.15 这类乘积浮点略低于整数 */
  const byRatio = Math.floor(n * TRANSCRIPT_MATCH_MAX_WER + 1e-9)
  return Math.min(TRANSCRIPT_MATCH_MAX_ERRORS, byRatio)
}

/**
 * ⭐ 重复词：词级对齐里「原文已有的词被多读出来」（多读词不在原文里 = 普通错词，不算重复词）。
 * 每个多读词一项（`it it it` 相对原文一个 `it` → ['it','it']）；空原文 / 空转写返回 []。
 */
export function repetitionsOf(reference: string, transcript: string): string[] {
  const keys = referenceKeysOf(transcriptTokensOf(reference))
  if (keys.size === 0) return []
  const reps: string[] = []
  for (const op of wordMismatches(reference, transcript)) {
    if (op.kind !== 'insert' || !op.heard) continue
    if (keys.has(compareKeyOf(op.heard))) reps.push(op.heard)
  }
  return reps
}

/**
 * ⭐ 去重后的错词表：换词 / 漏词记原词（reference），原文没有的多读记听到的词（heard）；
 * 相同单词出现多次只保留一次（按比较键去重：同词、five/5 都算同一个词）。
 * ⚠️ 原文已有的词被多读（重复词）不算错词，只计入 `repetitionsOf`（暂不扣分）。
 */
export function wrongWordsOf(reference: string, transcript: string): string[] {
  const refTokens = transcriptTokensOf(reference)
  const keys = referenceKeysOf(refTokens)
  const seen = new Set<string>()
  const words: string[] = []
  for (const op of wordMismatches(reference, transcript)) {
    const word = op.kind === 'insert' ? op.heard : op.reference
    if (!word) continue
    const key = compareKeyOf(word)
    if (op.kind === 'insert' && keys.has(key)) continue
    if (seen.has(key)) continue
    seen.add(key)
    words.push(word)
  }
  return words
}

/** 原文 vs ASR 转写 → 是否对得上（无非英文内容、去重错词数 ≤ 允许错词数）；空原文 / 空转写永不通过。 */
export function transcriptMatchOf(reference: string, transcript: string): TranscriptMatch {
  const rt = transcriptTokensOf(reference)
  const ht = transcriptTokensOf(transcript)
  const nonEnglish = nonEnglishContentOf(transcript)
  const edits = wordEditDistance(rt, ht)
  const wer = rt.length === 0 ? 1 : edits / rt.length
  const allowedErrors = allowedWrongWordsOf(rt.length)
  /** 空转写不算「错 0 个词」；非英文内容直接不通过 */
  const gateOk = rt.length > 0 && ht.length > 0 && nonEnglish === ''
  const wrongWords = gateOk ? wrongWordsOf(reference, transcript) : []
  const repetitions = gateOk ? repetitionsOf(reference, transcript) : []
  return {
    matched: gateOk && wrongWords.length <= allowedErrors,
    wer: Math.round(wer * 10000) / 10000,
    wrongWords,
    repetitions,
    nonEnglish,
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

/** 词级对齐 → 非 equal 的操作（给弹窗列出「原词 → 听成什么」）；数词与数字先按比较键归一 */
export function wordMismatches(reference: string, transcript: string): WordMismatchOp[] {
  const a = transcriptTokensOf(reference)
  const b = transcriptTokensOf(transcript)
  const ka = a.map(compareKeyOf)
  const kb = b.map(compareKeyOf)
  const dp: number[][] = Array.from({ length: ka.length + 1 }, (_, i) => {
    const row = new Array<number>(kb.length + 1).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j <= kb.length; j++) dp[0]![j] = j
  for (let i = 1; i <= ka.length; i++) {
    for (let j = 1; j <= kb.length; j++) {
      dp[i]![j] =
        ka[i - 1] === kb[j - 1]
          ? dp[i - 1]![j - 1]!
          : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i - 1]![j]!, dp[i]![j - 1]!)
    }
  }
  const rev: WordMismatchOp[] = []
  let i = ka.length
  let j = kb.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && ka[i - 1] === kb[j - 1]) {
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
