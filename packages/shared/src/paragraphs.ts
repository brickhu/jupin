/**
 * ⭐ 把粘贴进来的英文切成**段落**（一段 = 一条朗读单元）。
 *
 * ⚠️⚠️ 拆分是**确定性**的（空行分隔），**不交给模型判**（2026-09 用户决定）。
 *    理由：模型判切分不稳定（同一段今天切两条、明天切一条），而「段数 = 条数」
 *    这件事必须可预期 —— 它还决定了要花几次 TTS。
 *    超过长度上限的原文在后续候选生成阶段按「优先摘录、其次改写」压到上限内，
 *    这里仍然只按空行切分，不做自动截断/切句。
 *
 * ⚠️ 段内的单个换行当作**硬折行**（粘进来的文本常常是折过行的），归一成一个空格 ——
 *    否则同一句话会因为「有没有折行」算出两个不同的 id（内容寻址：id = sha256(text)）。
 *
 * ⚠️ 只做「切段 + 段内空白归一」：**不纠错、不去标点、不改大小写** —— 那是下一步 LLM 的事。
 */
export function splitParagraphs(input: string): string[] {
  return String(input ?? '')
    // 空行分段（行内允许有空白，Windows 的 \r\n 也认）
    .split(/\r?\n\s*\r?\n+/)
    // 段内：换行/制表/多空格一律归一成一个空格，再去首尾
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p !== '')
}

/** 一条金句英文正文的英文词数硬上限（与评分 / 逐词时间轴同一套 plainWordsOf 分词） */
export const MAX_ARTICLE_WORDS = 50

/** 作者署名（`articles.author`）的长上限 —— 解析出的署名本来就 ≤40；admin 手填留余量 */
export const AUTHOR_MAX_LENGTH = 64

/**
 * 作者署名 → 数据库 / 接口里存的值：去首尾空白、压中间空白，空 = null。
 * ⚠️ 它是内容字段，不参与正文、不参与 `articleId`；`null` = 不知道 / 没有署名。
 */
export function normalizeAuthor(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/\s+/g, ' ').trim()
  return s === '' ? null : s.slice(0, AUTHOR_MAX_LENGTH)
}

/** `splitAttribution` 的结果：去掉署名后的正文 + 独立保存的作者（没有署名 = null） */
export interface AttributionSplit {
  text: string
  author: string | null
}

/**
 * ⭐ **拆出句尾的作者署名** —— `… else.—Margaret Mead` → `{ text: '… else.', author: 'Margaret Mead' }`
 *
 * ⚠️ 判据必须收紧，否则会误伤正常句子里的破折号从句：
 *    · 只有**句末**、破折号（— / – / --/ ~）后面、**大写开头**的 1–5 个词才算署名；
 *    · 拆掉之后**至少还剩 3 个词**（"Hi — Bob" 这种整句就是署名的，不动）；
 *    · 署名本身不超过 40 个字符（再长更像正常的破折号内容）。
 *    · `by` 前缀（`— by Maya Angelou`）认，但 `author` 只存人名。
 * ⚠️ 它是**内容规范化**，不是纠错 —— 在 `splitParagraphs` 之后、算 `articleId` 之前调用。
 * ⚠️ 拆出来的作者存独立的 `articles.author`，**不拼回正文**；正文仍按 `text` 算 id。
 */
export function splitAttribution(input: string): AttributionSplit {
  const text = String(input ?? '').trim()
  if (text === '') return { text, author: null }

  const m = /\s*(?:—|–|--|~)\s*(?:by\s+)?([A-Z][A-Za-z.''’-]*(?:\s+[A-Z][A-Za-z.''’-]*){0,4})\s*$/.exec(text)
  if (!m) return { text, author: null }

  const author = (m[1] ?? '').trim()
  if (author.length === 0 || author.length > 40) return { text, author: null }

  const cut = text.slice(0, m.index).trim()
  /** ⚠️ 去掉后太短 ⇒ 不像是"句子 + 署名"，更像整句只有这个名字 */
  if (cut.split(/\s+/).filter(Boolean).length < 3) return { text, author: null }
  return { text: cut, author }
}

/** 只要去掉署名的正文（老的调用方用这个；要保留作者请用 `splitAttribution`） */
export function stripAttribution(input: string): string {
  return splitAttribution(input).text
}
