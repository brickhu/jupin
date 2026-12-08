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
