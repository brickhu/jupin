/**
 * ⭐ **逐词音节的展示切分**（词表分块 → pre / lead / rest）。
 *
 * ⚠️ 录音态的**下划线 / 复述单位是单词**，不是音节（B411）；音节切分只作逐词文本分组，
 *    金句复述的灰色圆点按各音节字符数铺在字符位上。
 *
 * ⚠️ 数据里的 `syllables` 是**拼写分块**（拼起来正好等于原词，含标点）。
 *    不满足这条就整词当一块 —— 宁可退化成"首字母亮"，也不把词切歪。
 * ⚠️ 只做展示：不改 `text`、不参与评分（评分看的是 `plainWordsOf`）。
 */

export interface SyllablePart {
  /** 音节开头的非字母（引号 / 括号…）—— 不上色 */
  pre: string
  /** 首字母（accent 色） */
  lead: string
  /** 剩余部分 */
  rest: string
}

function splitSyllable(chunk: string): SyllablePart {
  const m = /^([^A-Za-z]*)([A-Za-z]?)([\s\S]*)$/.exec(chunk)
  if (!m) return { pre: chunk, lead: '', rest: '' }
  return { pre: m[1]!, lead: m[2]!, rest: m[3]! }
}

/**
 * 把一个词切成音节视图。`syllables` 缺失 / 拼不回去 ⇒ 整词一块。
 *
 * @param text 原词（含可能粘在词尾的标点，如 `disagree,`）
 * @param syllables 内容里的拼写分块（`['dis','agree,']`）
 */
export function syllablePartsOf(text: string, syllables?: readonly string[] | null): SyllablePart[] {
  const word = String(text ?? '')
  const chunks = (syllables ?? []).map((s) => String(s ?? '')).filter((s) => s !== '')
  /** 拼不回去 = 数据与正文不同源 ⇒ 整词一块，绝不切歪 */
  const safe = chunks.length > 0 && chunks.join('') === word ? chunks : [word]
  return safe.map(splitSyllable)
}

/**
 * 同上，但 `core` 是**去掉首尾标点后的词**（播放器把 `disagree,` 拆成
 * `lead='' / word='disagree' / trail=','`）。
 *
 * ⚠️ 分块里带的标点（`['dis','agree,']`）要在这里裁掉，否则会与 trail 重复。
 * 做法：在拼回去的整串里定位 core，再按原分块边界切出重叠部分。
 * 定位不到 / 拼不全 ⇒ 整词一块（与 `syllablePartsOf` 同一条兜底）。
 */
export function syllablePartsOfWord(core: string, syllables?: readonly string[] | null): SyllablePart[] {
  const word = String(core ?? '')
  const chunks = (syllables ?? []).map((s) => String(s ?? '')).filter((s) => s !== '')
  if (chunks.length === 0) return [splitSyllable(word)]
  const joined = chunks.join('')
  const start = joined.indexOf(word)
  if (start < 0) return [splitSyllable(word)]
  const end = start + word.length
  const sliced: string[] = []
  let off = 0
  for (const chunk of chunks) {
    const s = Math.max(start, off)
    const e = Math.min(end, off + chunk.length)
    if (e > s) sliced.push(joined.slice(s, e))
    off += chunk.length
  }
  if (sliced.length === 0 || sliced.join('') !== word) return [splitSyllable(word)]
  return sliced.map(splitSyllable)
}

/** 金句复述里要隐藏的字符：ASCII 字母 / 数字，以及带大小写之分的字母（如 café 的 é）；标点 / 符号保持显示 */
function isMaskedChar(ch: string): boolean {
  if (/[A-Za-z0-9]/.test(ch)) return true
  return ch.toUpperCase() !== ch.toLowerCase()
}

/** 金句复述的一段：连续隐藏字符，或连续词内标点 */
export interface ReciteSegment {
  text: string
  /** true = 字母 / 数字（masked 时透明并盖圆点）；false = 词内标点（保持显示、不盖圆点） */
  hide: boolean
  /** hide 段的圆点序号（一字符一颗）；标点段为 [] */
  dots: number[]
}

/**
 * ⭐ **金句复述按字符分段**（保留词内标点，只隐藏字母 / 数字）。
 * 例：`you're` → `you`（隐藏，3 颗圆点）/ `'`（显示，无圆点）/ `re`（隐藏，2 颗圆点）；
 *     `it's` → `it` / `'` / `s`。词首尾外面的标点不在这里（已由 shared splitWordBlock 拆到外侧）。
 * 结果总是按原文拼接回去；隐藏 / 恢复共用同一份结构，宽度不随 masked 改变。
 */
export function splitReciteRuns(text: string): ReciteSegment[] {
  const chars = Array.from(String(text ?? ''))
  const segments: ReciteSegment[] = []
  let buf = ''
  let curHide = false
  const flush = (): void => {
    if (buf === '') return
    segments.push({ text: buf, hide: curHide, dots: curHide ? dotPlaceholders(buf) : [] })
    buf = ''
  }
  for (const ch of chars) {
    const hide = isMaskedChar(ch)
    if (buf !== '' && hide !== curHide) flush()
    curHide = hide
    buf += ch
  }
  flush()
  return segments
}

/**
 * ⭐ **金句复述的圆点占位**：给一段隐藏文本（字母 / 数字）生成一字符一颗的圆点序号数组。
 * ⚠️ 只传隐藏段；标点段不传（它们保持显示、不盖圆点）。供 WXML `wx:for` 用，不改文字也不参与排版。
 */
export function dotPlaceholders(text: string): number[] {
  const chars = Array.from(String(text ?? ''))
  const dots: number[] = []
  for (let i = 0; i < chars.length; i++) dots.push(i)
  return dots
}
