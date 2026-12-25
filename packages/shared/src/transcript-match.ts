/**
 * ⭐ 内容门槛：ASR 转写是否「对得上」原文（2026-12-25 定）。
 *
 * 只判断是不是在按原文正常读，不评价发音准不准：
 *   · 硬门槛（server 在调用本匹配前先查）：中文等非拉丁文字、非英文语言 → 直接拒绝；
 *   · 归一化：NFKC、小写、缩略词展开（don't → do not）、弯撇号 / 标点 / 连字符 / 多余空白忽略；
 *     英文数词与阿拉伯数字等价（three ↔ 3、twenty-five ↔ 25、twenty twenty-six ↔ 2026、
 *     nineteen oh five ↔ 1905、three point five ↔ 3.5），`%` / `per cent` / `pct` 归一为 percent；
 *     错词展示仍用原词形；
 *   · 词级 Levenshtein 编辑距离（按归一后的比较 token：替换 / 漏词 / 多词各记 1）：
 *       `相似度 = 1 - 编辑距离 / max(原文词数, 转写词数)`；
 *   · **相似度严格大于 79% 才通过**（>0.79；正好 79% 不过）；无固定“最多错 N 个词”上限；
 *   · 空原文 / 空转写 / 非英文文字永不通过；WER 只留作日志诊断，不决定门槛。
 */
export const TRANSCRIPT_SIMILARITY_MIN = 0.79

/** 英文数词（单个词）→ 数字 */
const NUMBER_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
}
const NUMBER_TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
}
const NUMBER_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}
const NUMBER_SCALES: Record<string, number> = {
  thousand: 1000,
  million: 1000 * 1000,
  billion: 1000 * 1000 * 1000,
  trillion: 1000 * 1000 * 1000 * 1000,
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

/**
 * 常见缩略词统一展开成完整词。**不能直接去撇号**：
 * `we're` 与 `were`、`it's` 与 `its` 是不同词；明确映射后两侧都可与完整写法对齐。
 * 无撇号写法只收不会与普通英文词冲突的形式（如 dont / cant；不含 were / well / its / ill）。
 */
const CONTRACTIONS: Record<string, string> = {
  "i'm": 'i am', "i've": 'i have', "i'll": 'i will', "i'd": 'i would',
  im: 'i am', ive: 'i have',
  "you're": 'you are', "you've": 'you have', "you'll": 'you will', "you'd": 'you would',
  youre: 'you are', youve: 'you have', youll: 'you will', youd: 'you would',
  "he's": 'he is', "he'd": 'he would', "he'll": 'he will',
  hes: 'he is',
  "she's": 'she is', "she'd": 'she would', "she'll": 'she will',
  shes: 'she is',
  "it's": 'it is', "it'd": 'it would', "it'll": 'it will',
  "we're": 'we are', "we've": 'we have', "we'll": 'we will', "we'd": 'we would',
  weve: 'we have',
  "they're": 'they are', "they've": 'they have', "they'll": 'they will', "they'd": 'they would',
  theyre: 'they are', theyve: 'they have', theyll: 'they will', theyd: 'they would',
  "that's": 'that is', "that'd": 'that would', "that'll": 'that will',
  thats: 'that is',
  "there's": 'there is', "there'd": 'there would', "there'll": 'there will',
  theres: 'there is',
  "here's": 'here is', "what's": 'what is', "who's": 'who is', "where's": 'where is',
  heres: 'here is', whats: 'what is', whos: 'who is', wheres: 'where is',
  "when's": 'when is', "why's": 'why is', "how's": 'how is',
  "let's": 'let us', cannot: 'can not',
  "aren't": 'are not', "can't": 'can not', "couldn't": 'could not', "didn't": 'did not',
  "doesn't": 'does not', "don't": 'do not', "hadn't": 'had not', "hasn't": 'has not',
  "haven't": 'have not', "isn't": 'is not', "mustn't": 'must not', "needn't": 'need not',
  "mightn't": 'might not', "shouldn't": 'should not', "wasn't": 'was not', "weren't": 'were not',
  "won't": 'will not', "wouldn't": 'would not', "shan't": 'shall not', "ain't": 'is not',
  arent: 'are not', cant: 'can not', couldnt: 'could not', didnt: 'did not',
  doesnt: 'does not', dont: 'do not', hadnt: 'had not', hasnt: 'has not',
  havent: 'have not', isnt: 'is not', mustnt: 'must not', neednt: 'need not',
  mightnt: 'might not', shouldnt: 'should not', wasnt: 'was not', werent: 'were not',
  wont: 'will not', wouldnt: 'would not', shant: 'shall not', aint: 'is not',
}

/** 预处理：NFKC / 小写 / 缩略词展开 / 去撇号 / 小数与百分号归一 / 去千分位逗号 / 标点转空格 */
function preparedTextOf(text: string): string {
  const withApostrophes = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
  const expanded = withApostrophes.replace(/[a-z]+(?:'[a-z]+)*/g, (word) => CONTRACTIONS[word] ?? word)
  return expanded
    .replace(/'/g, '')
    /** 数字里的小数点变成 point，让 3.5 与 three point five 走同一套比较 token */
    .replace(/(\d)\.(?=\d)/g, '$1 point ')
    .replace(/%/g, ' percent ')
    .replace(/\bper\s+cent\b/g, ' percent ')
    .replace(/\bpct\b/g, ' percent ')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** 归一化成词（保留原词形与数词写法，缩略词已展开）：`Don't stop—it's 2026.` → ['do','not','stop','it','is','2026'] */
export function transcriptTokensOf(text: string): string[] {
  const norm = preparedTextOf(text)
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

const DIGITS_RE = /^\d+$/

function digitsKeyOf(token: string): string {
  return token.replace(/^0+(?=\d)/, '')
}

/** 解析 0–99 的英文数词（tens 可带一个 1–9 的 units；零不跟单位） */
function parseUnder100(words: string[], start: number): { value: number; end: number } | null {
  const w = words[start]
  if (w === undefined) return null
  const tens = NUMBER_TENS[w]
  if (tens !== undefined) {
    let value = tens
    let end = start + 1
    const next = words[end]
    const unit = next !== undefined ? NUMBER_UNITS[next] : undefined
    if (unit !== undefined && unit > 0) {
      value += unit
      end += 1
    }
    return { value, end }
  }
  const teens = NUMBER_TEENS[w]
  if (teens !== undefined) return { value: teens, end: start + 1 }
  const unit = NUMBER_UNITS[w]
  if (unit !== undefined) return { value: unit, end: start + 1 }
  return null
}

function isEnglishNumberStart(w: string): boolean {
  return NUMBER_UNITS[w] !== undefined || NUMBER_TEENS[w] !== undefined || NUMBER_TENS[w] !== undefined
}

/**
 * 从 start 开始解析一段英文整数（可含 hundred / thousand / million / billion 与可选的 and）：
 *   twenty five → 25；one hundred and five → 105；two thousand and twenty-six → 2026；three → 3。
 * 解析不到返回 null（调用方按普通词处理）。
 */
function parseEnglishNumber(words: string[], start: number): { value: number; end: number } | null {
  let i = start
  let total = 0
  let current = 0
  let hasCurrent = false
  let consumed = false
  while (i < words.length) {
    const w = words[i]!
    if (w === 'and') {
      const next = words[i + 1]
      if (!consumed || !next || (!isEnglishNumberStart(next) && NUMBER_SCALES[next] === undefined)) break
      i += 1
      continue
    }
    if (w === 'hundred') {
      if (current === 0) break
      current *= 100
      i += 1
      consumed = true
      continue
    }
    const scale = NUMBER_SCALES[w]
    if (scale !== undefined) {
      if (current === 0) break
      total += current * scale
      current = 0
      hasCurrent = false
      i += 1
      consumed = true
      continue
    }
    const small = parseUnder100(words, i)
    if (small) {
      /** under-100 的数词只允许接在 100 的整数倍后面（one hundred twenty three）；逗号列举的 one two 各自成词 */
      if (hasCurrent && (current < 100 || current % 100 !== 0)) break
      current += small.value
      hasCurrent = true
      i = small.end
      consumed = true
      continue
    }
    break
  }
  if (!consumed) return null
  return { value: total + current, end: i }
}

/** 比较用 token：key 是归一后的比较键（数字统一成阿拉伯数字串），label 是展示原词形 */
interface MatchToken {
  key: string
  label: string
  /** 来自英文数词解析（用于年份读法合并）；阿拉伯数字 token 不带这个标记 */
  wordNumber?: boolean
  value?: number
}

/**
 * 把原文 / 转写变成比较用 token 序列（统一的数字语法管线）：
 *   · 阿拉伯数字 token → 去前导 0 的字符串（3、2026）；
 *   · 英文数词短语 → 数字键（three → 3、twenty-five → 25、two thousand and twenty-six → 2026）；
 *   · 相邻两个 10–99 的英文数词短语 → 年份读法（twenty twenty-six → 2026、nineteen ninety-eight → 1998）；
 *   · 年份里夹 oh / o（nineteen oh five → 1905、twenty oh five → 2005）；
 *   · 小数：数字 + point + 数字（three point five / 3 point 5 → 3.5；末尾 0 去掉）；
 *   · 其余词保持原词；`%` 已预处理成 percent，所以 10% 与 ten percent 都是 [10, percent]。
 * ⚠️ 形如 one two three 的连续单个短数词不会并成 123（parseEnglishNumber 每个只吃一个词）。
 */
function compareTokensOf(text: string): MatchToken[] {
  const words = transcriptTokensOf(text)
  const raw: MatchToken[] = []
  for (let i = 0; i < words.length; ) {
    const w = words[i]!
    if (DIGITS_RE.test(w)) {
      raw.push({ key: digitsKeyOf(w), label: w })
      i += 1
      continue
    }
    const parsed = isEnglishNumberStart(w) ? parseEnglishNumber(words, i) : null
    if (parsed) {
      raw.push({
        key: String(parsed.value),
        label: words.slice(i, parsed.end).join(' '),
        wordNumber: true,
        value: parsed.value,
      })
      i = parsed.end
      continue
    }
    raw.push({ key: w, label: w })
    i += 1
  }
  /** 小数：数值 token + point + 数值 token（可连续多位）→ 3.5 / 3.56 */
  const tokens: MatchToken[] = []
  for (let i = 0; i < raw.length; ) {
    const a = raw[i]!
    const point = raw[i + 1]
    const firstFrac = raw[i + 2]
    const aNumeric = a.wordNumber === true || DIGITS_RE.test(a.label)
    const fracNumeric = (t: MatchToken | undefined): boolean =>
      t !== undefined && (t.wordNumber === true || DIGITS_RE.test(t.label))
    if (aNumeric && point?.key === 'point' && fracNumeric(firstFrac)) {
      let j = i + 2
      const fracParts: string[] = []
      const labels: string[] = [a.label, point.label]
      while (j < raw.length && fracNumeric(raw[j])) {
        const t = raw[j]!
        /** 小数点后的数字串保留前导 0（3.05）；英文数词按数值（five → 5、twenty five → 25） */
        fracParts.push(DIGITS_RE.test(t.label) ? t.label : t.key)
        labels.push(t.label)
        j += 1
      }
      const frac = fracParts.join('').replace(/0+$/, '')
      const intPart = a.key
      tokens.push({ key: frac ? `${intPart}.${frac}` : intPart, label: labels.join(' ') })
      i = j
      continue
    }
    tokens.push(a)
    i += 1
  }
  /** 年份读法：两个相邻的 10–99 英文数词短语（twenty twenty-six / nineteen ninety-eight）合成四位年份 */
  const out: MatchToken[] = []
  for (let i = 0; i < tokens.length; ) {
    const a = tokens[i]!
    const b = tokens[i + 1]
    const c = tokens[i + 2]
    if (
      a.wordNumber === true &&
      b?.wordNumber === true &&
      a.value !== undefined &&
      b.value !== undefined &&
      a.value >= 10 &&
      a.value <= 99 &&
      b.value >= 10 &&
      b.value <= 99
    ) {
      const year = a.value * 100 + b.value
      out.push({ key: String(year), label: `${a.label} ${b.label}` })
      i += 2
    } else if (
      a.wordNumber === true &&
      a.value !== undefined &&
      a.value >= 10 &&
      a.value <= 99 &&
      (b?.key === 'oh' || b?.key === 'o') &&
      c !== undefined &&
      c.wordNumber === true &&
      c.value !== undefined &&
      c.value >= 0 &&
      c.value <= 9
    ) {
      const year = a.value * 100 + c.value
      out.push({ key: String(year), label: `${a.label} ${b.label} ${c.label}` })
      i += 3
    } else {
      out.push(a)
      i += 1
    }
  }
  return out
}

interface InternalOp {
  kind: 'replace' | 'delete' | 'insert'
  reference?: MatchToken
  heard?: MatchToken
}

/** 词级对齐（按比较键）：返回对齐结果与参考 / 转写两侧的比较 token */
function alignMatchTokens(reference: string, transcript: string): {
  reference: MatchToken[]
  transcript: MatchToken[]
  ops: InternalOp[]
} {
  const a = compareTokensOf(reference)
  const b = compareTokensOf(transcript)
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j <= b.length; j++) dp[0]![j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i]![j] =
        a[i - 1]!.key === b[j - 1]!.key
          ? dp[i - 1]![j - 1]!
          : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i - 1]![j]!, dp[i]![j - 1]!)
    }
  }
  const rev: InternalOp[] = []
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1]!.key === b[j - 1]!.key) {
      i--
      j--
    } else if (i > 0 && j > 0 && dp[i]![j] === dp[i - 1]![j - 1]! + 1) {
      rev.push({ kind: 'replace', reference: a[i - 1], heard: b[j - 1] })
      i--
      j--
    } else if (i > 0 && dp[i]![j] === dp[i - 1]![j]! + 1) {
      rev.push({ kind: 'delete', reference: a[i - 1] })
      i--
    } else {
      rev.push({ kind: 'insert', heard: b[j - 1] })
      j--
    }
  }
  return { reference: a, transcript: b, ops: rev.reverse() }
}

export interface TranscriptMatch {
  matched: boolean
  /** 词级 Levenshtein 相似度 = 1 - 编辑距离 / max(原文比较词数, 转写比较词数) */
  similarity: number
  /** 词级 WER（编辑数 ÷ 原文词数；只作日志诊断，不决定门槛） */
  wer: number
  /** 编辑操作涉及的词（换词 / 漏词记原词，多读记听到的词；同词去重，仅诊断展示） */
  wrongWords: string[]
  /** 原文已有的词被多读出来的项（只记录观察；相似度仍按通用编辑距离计入多读） */
  repetitions: string[]
  /** 转写里的非英文文字片段（空串 = 无）；非空直接不通过 */
  nonEnglish: string
  referenceTokens: string[]
  transcriptTokens: string[]
}

/** 比较用 token 的 key 序列（数字已归一）；语言硬门槛用它确认转写词是否都在英文原文里 */
export function transcriptCompareKeysOf(text: string): string[] {
  return compareTokensOf(text).map((t) => t.key)
}

/**
 * ⭐ 重复词：词级对齐里「原文已有的词被多读出来」（多读词不在原文里 = 普通错词，不算重复词）。
 * 每个多读词一项（`it it it` 相对原文一个 `it` → ['it','it']）；空原文 / 空转写返回 []。
 */
export function repetitionsOf(reference: string, transcript: string): string[] {
  const { reference: refTokens, ops } = alignMatchTokens(reference, transcript)
  const keys = new Set(refTokens.map((t) => t.key))
  const reps: string[] = []
  if (keys.size === 0) return reps
  for (const op of ops) {
    if (op.kind !== 'insert' || !op.heard) continue
    if (keys.has(op.heard.key)) reps.push(op.heard.label)
  }
  return reps
}

/**
 * ⭐ 去重后的错词表：换词 / 漏词记原词（reference），原文没有的多读记听到的词（heard）；
 * 相同单词出现多次只保留一次（按比较键去重：同词、three/3 都算同一个词）。
 * ⚠️ 这里只是诊断列表的去重口径；**是否通过由词级 Levenshtein 相似度决定**，重复词也按多读计入编辑距离。
 */
export function wrongWordsOf(reference: string, transcript: string): string[] {
  const { reference: refTokens, ops } = alignMatchTokens(reference, transcript)
  const keys = new Set(refTokens.map((t) => t.key))
  const seen = new Set<string>()
  const words: string[] = []
  for (const op of ops) {
    const tok = op.kind === 'insert' ? op.heard : op.reference
    if (!tok) continue
    if (op.kind === 'insert' && keys.has(tok.key)) continue
    if (seen.has(tok.key)) continue
    seen.add(tok.key)
    words.push(tok.label)
  }
  return words
}

/**
 * 原文 vs ASR 转写 → 是否对得上（无非英文文字、非空、词级相似度 > 0.79）。
 * 编辑距离按归一后的比较 token（数字 / 百分比 / 小数已等价）；空原文 / 空转写永不通过。
 */
export function transcriptMatchOf(reference: string, transcript: string): TranscriptMatch {
  const rt = transcriptTokensOf(reference)
  const ht = transcriptTokensOf(transcript)
  const nonEnglish = nonEnglishContentOf(transcript)
  /** 空转写不算「错 0 个词」；非英文文字直接不通过 */
  const gateOk = rt.length > 0 && ht.length > 0 && nonEnglish === ''
  const aligned = gateOk ? alignMatchTokens(reference, transcript) : null
  const refKeys = new Set((aligned?.reference ?? []).map((t) => t.key))
  const wrongWords: string[] = []
  const repetitions: string[] = []
  const seenWrong = new Set<string>()
  for (const op of aligned?.ops ?? []) {
    if (op.kind === 'insert') {
      if (!op.heard) continue
      if (refKeys.has(op.heard.key)) {
        repetitions.push(op.heard.label)
      } else if (!seenWrong.has(op.heard.key)) {
        seenWrong.add(op.heard.key)
        wrongWords.push(op.heard.label)
      }
    } else if (op.reference) {
      if (seenWrong.has(op.reference.key)) continue
      seenWrong.add(op.reference.key)
      wrongWords.push(op.reference.label)
    }
  }
  const edits = aligned?.ops.length ?? 0
  const refCount = aligned?.reference.length ?? 0
  const hypCount = aligned?.transcript.length ?? 0
  const maxCount = Math.max(refCount, hypCount)
  const similarity = maxCount === 0 ? 0 : 1 - edits / maxCount
  const wer = rt.length === 0 ? 1 : edits / rt.length
  return {
    matched: gateOk && similarity > TRANSCRIPT_SIMILARITY_MIN,
    similarity: Math.round(similarity * 10000) / 10000,
    wer: Math.round(wer * 10000) / 10000,
    wrongWords,
    repetitions,
    nonEnglish,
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
  return alignMatchTokens(reference, transcript).ops.map((op) => ({
    kind: op.kind,
    ...(op.reference ? { reference: op.reference.label } : {}),
    ...(op.heard ? { heard: op.heard.label } : {}),
  }))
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
