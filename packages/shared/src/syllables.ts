/**
 * ⭐ 英文音节数 —— **纯算法**，从正文直接数（prd §7.6：`得分 × 难度系数 × 音节数`）。
 *
 * ⚠️⚠️ 为什么不用 `words[].syllables`（CMU 词典算出来的那列）：
 *    那是**内容管线的产物**，库里有 `words` 为空的行（内容缺口），
 *    而且同一句过了不同批次的管线可能对不上。奖励乘数必须只依赖**正文**这一个输入 ——
 *    同样的正文永远同样的数，换一台机器、重跑一次管线都不变。
 *
 * ⚠️ 它是**估算**，不是词典：英语拼写与发音不同源，规则法必然有偏差。
 *    已知**高估**（多算 1 拍）：`merely` / `quiet` / `business` / `requires` / `prolonged`；
 *    已知**低估**：全大写缩写（`USA` 算 1）。整体偏差约 ±10%，
 *    对乘数来说可以接受（差一拍 ≈ 单次多/少一块上下）；要精确就得查词典。
 */

/** 词 = 字母与撇号；数字串单独成词（`4:30` 的两个数各算一拍） */
const TOKEN = /[A-Za-z']+|\d+/g

/** 一个词的音节数（估算） —— 元音组计数 + 词尾不发音的 e */
export function syllablesOfWord(word: string): number {
  if (/^\d+$/.test(word)) return 1
  const core = String(word).toLowerCase().replace(/[^a-z]/g, '')
  if (core === '') return 0
  /**
   * 没有元音字母的词：`s` / `'s` 这种撇号残片不算拍（返回 0），
   * 其余（`Mr` / `USA`）按 1 拍兜底 —— 宁可少算也不要凭空吞掉一个词。
   */
  if (!/[aeiouy]/.test(core)) return core.length > 1 ? 1 : 0

  const groups = core.match(/[aeiouy]+/g)?.length ?? 0
  let n = groups
  /**
   * 词尾不发音的 e：`make` 是 1 拍不是 2 拍。三个例外不减：
   *   · 前面还是元音（`free` / `see`）：那个 e 本来就在元音组里；
   *   · 辅音 + `le`（`table` / `people`）：l 自己撑起一拍；
   *   · 元音组只有 1 个（`the` / `are`）：减完就成 0 了。
   */
  if (
    groups > 1 &&
    core.endsWith('e') &&
    !/[aeiouy]e$/.test(core) &&
    !/[^aeiouy]le$/.test(core)
  ) {
    n -= 1
  }
  return Math.max(1, n)
}

/** 一段英文的音节数（估算）—— 标点 / 空格不计 */
export function syllablesOfText(text: string): number {
  let total = 0
  for (const m of String(text ?? '').matchAll(TOKEN)) total += syllablesOfWord(m[0])
  return total
}
