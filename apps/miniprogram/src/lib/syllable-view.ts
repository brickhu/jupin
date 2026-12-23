/**
 * ⭐ **逐词音节的展示切分**（录音面板"按音节看句子"用）。
 *
 * 录音时要一眼看出这个词有几个音节、从哪儿断开：
 *   `absolutely` → `ab · solute · ly`，每个音节的**首字母**用 accent 色，
 *   单音节词就是首字母亮（`are` → `a` re）。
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

/**
 * ⭐ **金句复述的圆点占位**：字符串里有几个字符就返回几颗圆点的序号数组
 * （按 Unicode 码点计；词内撇号 / 连字符 / 引号都各占一位，与字符位置一一对应）。
 * 供 WXML `wx:for` 用；只描述"覆盖在原字符上方"的占位数量，不改文字，也不参与排版。
 */
export function dotPlaceholders(text: string): number[] {
  const chars = Array.from(String(text ?? ''))
  const dots: number[] = []
  for (let i = 0; i < chars.length; i++) dots.push(i)
  return dots
}
