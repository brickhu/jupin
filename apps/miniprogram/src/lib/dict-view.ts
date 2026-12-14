/**
 * ⭐ **词典查看组件的纯排版逻辑**（词性拆分 / 例句高亮 / AI 释义分块）。
 *
 * 为什么单独放一个文件：
 *   · WXML 里做不了字符串处理，组件里塞一堆正则会让 `word-sheet.ts` 变成第二个数据层；
 *   · 这三段都是**确定性**的：给定词典字段就得到固定视图，单测能钉住边界
 *     （比如例句里的 `seashells` 不该被 `seashell` 误高亮）。
 */

export interface DictSenseRow {
  /** 词性前缀：`n.` / `v.` / `adj.` …；没有就是空串 */
  pos: string
  /** 义项正文（去掉词性前缀） */
  text: string
}

/** 义项行形如 `n. 时机，机会` / `v. 回想起`；按第一个词性前缀拆两列 */
export function parseSenses(lines: string[]): DictSenseRow[] {
  const out: DictSenseRow[] = []
  for (const raw of Array.isArray(lines) ? lines : []) {
    const line = String(raw ?? '').trim()
    if (!line) continue
    const m = /^([a-z]+\.)\s*(.*)$/i.exec(line)
    if (m) out.push({ pos: m[1] ?? '', text: (m[2] ?? '').trim() || line })
    else out.push({ pos: '', text: line })
  }
  return out
}

export interface DictToken {
  text: string
  hit: boolean
}

/**
 * ⭐ 例句里高亮**目标词**。
 *
 * ⚠️ 按「字母 token」比对，不做子串匹配：
 *    查 `shell` 时，`seashell` 里的 `shell` **不能**被点亮（图里只点亮整词）。
 * ⚠️ 只认 `[A-Za-z'-]+`，标点 / 空格原样保留。
 */
export function highlightWordSegments(text: string, words: string[]): DictToken[] {
  const source = String(text ?? '')
  const forms = new Set(
    (Array.isArray(words) ? words : [])
      .map((w) => String(w ?? '').trim().toLowerCase())
      .filter((w) => w.length >= 2),
  )
  if (!source || forms.size === 0) return source ? [{ text: source, hit: false }] : []

  const out: DictToken[] = []
  const re = /[A-Za-z'-]+|[^A-Za-z'-]+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) {
    const part = m[0]
    const isWord = /^[A-Za-z'-]+$/.test(part)
    out.push({ text: part, hit: isWord && forms.has(part.toLowerCase()) })
  }
  return out.length > 0 ? out : [{ text: source, hit: false }]
}

export interface AiSegment {
  text: string
  bold: boolean
}

export interface AiBlock {
  type: 'heading' | 'paragraph' | 'bullet'
  segments: AiSegment[]
}

/** 行内 `**粗体**` → 分段（没写 `**` 就是一段普通文本） */
export function inlineBoldSegments(text: string): AiSegment[] {
  const source = String(text ?? '')
  if (!source) return []
  const parts = source.split(/\*\*/)
  const out: AiSegment[] = []
  parts.forEach((part, i) => {
    if (!part) return
    out.push({ text: part, bold: i % 2 === 1 })
  })
  return out.length > 0 ? out : [{ text: source, bold: false }]
}

/**
 * ⭐ 有道 AI 释义（纯文本 + markdown 子集）→ 可渲染的块。
 *
 * 支持：`### 小标题` / `- 列表` / 普通段落 / 行内 `**粗体**`。
 * 空行只用来分段；连续空行不产出空块。
 */
export function parseAiDefinition(text: string): AiBlock[] {
  const source = String(text ?? '')
  if (!source.trim()) return []
  const out: AiBlock[] = []
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const heading = /^#{1,6}\s*(.*)$/.exec(line)
    if (heading) {
      const body = (heading[1] ?? '').trim()
      if (body) out.push({ type: 'heading', segments: inlineBoldSegments(body) })
      continue
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    if (bullet) {
      const body = (bullet[1] ?? '').trim()
      if (body) out.push({ type: 'bullet', segments: inlineBoldSegments(body) })
      continue
    }
    out.push({ type: 'paragraph', segments: inlineBoldSegments(line) })
  }
  return out
}

/**
 * 词头显示：优先用文章给的**拼写分拍**（`sea·shell`），拿不到就用词典原形。
 *
 * ⚠️ 只有「分拍拼起来正好是这个词」才用带点的写法 —— 否则会把别的词的分拍
 *    贴到这个词头上（例如点的是 `seashells`，却拿了 `seashell` 的分拍）。
 */
export function displayWordOf(word: string, syllables?: string[] | null): string {
  const raw = String(word ?? '').trim()
  const parts = (Array.isArray(syllables) ? syllables : []).map((s) => String(s ?? ''))
  const joined = parts.join('')
  const plain = (s: string): string => s.replace(/[^A-Za-z'-]/g, '').toLowerCase()
  if (parts.length > 1 && plain(joined) === plain(raw)) {
    const dotted = parts
      .map((s) => s.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, ''))
      .filter(Boolean)
      .join('·')
    if (dotted) return dotted
  }
  return raw
}
