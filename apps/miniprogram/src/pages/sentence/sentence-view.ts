/**
 * ⭐ 「句子详情」页的视图模型 —— **纯函数**，页面只把结果塞进 data。
 *
 * 单独放一个文件是为了能单测：页面文件本身会调 `Page()`，在 vitest 里跑不起来；
 * 而这一页最容易错的恰恰是几条口径：
 *   · 统计没拉到是 `null`（显示 `—`），**不是 0**；
 *   · `challenge` / `tips` 为空时那一块**不显示**（空串），不补默认文案；
 *   · 难度缺失（老正文）时**不补默认档位**。
 */
import {
  GRAMMAR_MODIFIER_LABELS,
  GRAMMAR_PART_LABELS,
  LEXIS_KIND_LABELS,
  READING_SOUND_LABELS,
  SENTENCE_PATTERN_LABELS,
  endsWithPausePunctuation,
  isArticleKnowledge,
  isArticleStudy,
  knownTagsOf,
} from '@jushuo/shared'
import type { ArticleDetail } from '@jushuo/shared'
import { COPY } from '../../copy/zh-CN'

/** 还没拉到的数字怎么显示：`—` 是「未知」，绝不用 0 代替（0 是"确实没有"这个答案） */
export const UNKNOWN_TEXT = '—'

/** 一个词的展示形态（只取 `ArticleWordItem` 里这一页用得到的三列） */
export interface SentenceWordView {
  /** 原词，含标点（与 `plainWordsOf(text)` 同序） */
  text: string
  /** 标准写法音标；查不到是空串（不硬凑） */
  ipa: string
  /** 句重音：'' = 普通（不标）/ '重读' / '弱读' */
  stressLabel: string
}

/** 现行 study v2 的「怎么读」：一个词 + 它身上的读法（与 words 一一对应） */
export interface SentenceReadingWordView {
  text: string
  /** 1 重读 / -1 弱读 / 0 普通 */
  stress: number
  /** 词后停顿（意群边界）；空串 = 不停 */
  pauseAfter: string
  /** 和下一个词之间的音变标签（连读 / 失爆…）；空串 = 无 */
  afterLabel: string
}

export interface GrammarPartView {
  roleLabel: string
  text: string
  keyword: string
  note: string
}

export interface GrammarModifierView {
  roleLabel: string
  text: string
  modifies: string
  note: string
}

export interface GrammarClauseView {
  /** 例：主谓宾（SVO） */
  label: string
  text: string
  connector: string
  parts: GrammarPartView[]
  modifiers: GrammarModifierView[]
}

export interface ReadingChunkView {
  index: number
  text: string
  /** 这块是什么意思 / 在句里起什么作用 */
  meaning: string
  /** 固定顺序：重读 → 弱读 → 连读/失爆… → 收尾停顿 */
  notes: string[]
}

export interface LexisItemView {
  kindLabel: string
  text: string
  meaning: string
  usage: string
  pattern: string
}

/** 页面 data 的展示字段（页面再补 `navTop` / `loading` / `error`） */
export interface SentenceView {
  /** 主题色卡片的底色 / 字色（来自句子的 theme，缺失时按 id 推导） */
  bg: string
  fg: string
  text: string
  translation: string
  /** 作者署名；'' = 没有（译文尾部独立的 inline-block，不拼进译文） */
  author: string
  /** CEFR 档位（A1…C2）；'' = 内容里没有（老正文），不补默认值 */
  difficultyLabel: string
  tags: string[]
  /** 分类一行直接展示的文案（用中文逗号分隔） */
  tagsText: string
  words: SentenceWordView[]
  /** 词汇表折叠条上的句重音摘要（例：2重读，3弱读） */
  stressSummary: string
  /** 现行 study v2 是否存在（决定走新读法/新知识块，旧字段不再显示） */
  isStudyV2: boolean
  /** 现行 study v2 的「怎么读」：词 + 重读 / 弱读 / 停顿 / 词间音变 */
  readingWords: SentenceReadingWordView[]
  /** 现行 study v2：发音技巧（一条一句老师话） */
  pronunciationPoints: string[]
  /** 现行 study v2：语法知识点 */
  grammarPoints: string[]
  /** 现行 study v2：重点词汇与短语 */
  lexisPoints: string[]
  /** '' = 没有（整块不显示） */
  challenge: string
  /** ⭐ 朗读技巧（3–5 条，按展示顺序）；空数组 = 这一组不显示 */
  readingTips: string[]
  /** ⭐ 语法理解（3–5 条，按展示顺序）；空数组 = 这一组不显示 */
  grammarTips: string[]
  /** ⭐ 新结构：句型拆解（空数组 = 这一组不显示） */
  grammarClauses: GrammarClauseView[]
  /** ⭐ 新结构：朗读拆解（空数组 = 这一组不显示） */
  readingChunks: ReadingChunkView[]
  /** ⭐ 新结构：词汇与短语（空数组 = 这一组不显示） */
  lexis: LexisItemView[]
  /** ⭐ 新学习建议：老师写的一整篇建议正文（空串 = 不显示） */
  adviceText: string
  /** 参与人数；'—' = 还没拉到 */
  participantsText: string
  /** 收藏人数；'—' = 还没拉到 */
  favoritesText: string
}

/**
 * 句重音 → 界面上的标签。
 *
 * ⚠️ `0`（普通）**不标**：一句里绝大多数词都是普通，每个都挂一枚「普通」只会把
 *    真正的重读 / 弱读落点淹掉。
 */
export function stressLabelOf(stress: number): string {
  if (stress === 1) return COPY.messages.common.stressRead
  if (stress === -1) return COPY.messages.common.weakRead
  return ''
}

/**
 * 统计值 → 展示文案。
 * `null` = 还没拉到 ⇒ `—`；`0` 是答案，照实写 `0`。
 */
export function countText(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? String(n) : UNKNOWN_TEXT
}

/**
 * 一句的详情 → 页面展示字段。
 *
 * @param stats 来自 `lib/stats.ts` 的 `statsOf`：`null` 表示这一块还没拉到（**不是 0**）
 */
export function buildSentenceView(
  detail: ArticleDetail,
  stats: { participants: number | null; favorites: number | null },
): SentenceView {
  /** ⭐ 难度已经是标签（A1..C2），直接用 */
  const difficultyLabel = typeof detail.difficulty === 'string' ? detail.difficulty : ''

  /** 词表：丢掉空词（内容缺口时宁可少画，也不画一个空行） */
  const words: SentenceWordView[] = (detail.words ?? [])
    .map((w) => ({
      text: String(w?.text ?? ''),
      ipa: String(w?.ipa ?? '').trim(),
      stressLabel: stressLabelOf(Number(w?.stress)),
    }))
    .filter((w) => w.text !== '')

  const study = isArticleStudy(detail.tips) ? detail.tips : null

  return {
    /** ⭐ 统一主题：页面底色 / 文字色都用 UnoCSS 的 page 那组变量，不跟句子 theme */
    bg: 'var(--colors-page-1)',
    fg: 'var(--colors-page-on, #111111)',
    text: String(detail.text ?? '').trim(),
    translation: String(detail.translation ?? '').trim(),
    /** ⭐ 译文尾部的作者署名（独立 inline-block 展示；没有就不显示） */
    author: String(detail.author ?? '').trim(),
    difficultyLabel,
    /** ⭐ 只显示 12 个共鸣标签；老标签留在数据里，但不进前端 */
    tags: knownTagsOf(detail.tags),
    tagsText: knownTagsOf(detail.tags).join('，'),
    words,
    isStudyV2: study !== null,
    readingWords: study
      ? (detail.words ?? [])
          .map((w) => ({
            text: String(w?.text ?? ''),
            stress: Number(w?.stress) || 0,
            pauseAfter: endsWithPausePunctuation(String(w?.text ?? '')) ? '' : String(w?.pauseAfter ?? ''),
            afterLabel: w?.after?.type === 'link' ? READING_SOUND_LABELS.link : '',
          }))
          .filter((w) => w.text !== '')
      : [],
    pronunciationPoints: study ? study.pronunciation.map((s) => s.trim()).filter(Boolean) : [],
    grammarPoints: study ? study.grammar.map((s) => s.trim()).filter(Boolean) : [],
    lexisPoints: study ? study.lexis.map((s) => s.trim()).filter(Boolean) : [],
    stressSummary:
      words.filter((w) => w.stressLabel === COPY.messages.common.stressRead).length +
      COPY.messages.pages.sentenceSentenceView.buildSentenceView +
      words.filter((w) => w.stressLabel === COPY.messages.common.weakRead).length +
      COPY.messages.common.weakRead,
    challenge: String(detail.challenge ?? '').trim(),
    /**
     * ⭐ 学习建议：新结构按「句型拆解 / 朗读拆解 / 词汇与短语」三块渲染；
     *    存量旧数组仍按「朗读技巧 / 语法理解」两组展示。两种形状不混用。
     */
    readingTips: Array.isArray(detail.tips) ? tipTextsOf(detail.tips, 'reading') : [],
    grammarTips: Array.isArray(detail.tips) ? tipTextsOf(detail.tips, 'grammar') : [],
    grammarClauses: isArticleKnowledge(detail.tips) ? grammarClausesOf(detail.tips) : [],
    readingChunks: isArticleKnowledge(detail.tips) ? readingChunksOf(detail.tips) : [],
    lexis: isArticleKnowledge(detail.tips) ? lexisOf(detail.tips) : [],
    adviceText: typeof detail.tips === 'string' ? detail.tips.trim() : '',
    participantsText: countText(stats.participants),
    favoritesText: countText(stats.favorites),
  }
}

/** 取某一类学习建议的文本（保序、丢空） */
function tipTextsOf(tips: ArticleDetail['tips'], kind: 'reading' | 'grammar'): string[] {
  if (!Array.isArray(tips)) return []
  return tips
    .filter((t) => t && t.kind === kind)
    .map((t) => String(t.text ?? '').trim())
    .filter((text) => text !== '')
}

function grammarClausesOf(k: Extract<ArticleDetail['tips'], { schemaVersion: 1 }>): GrammarClauseView[] {
  return k.grammar.clauses.map((c) => ({
    label: `${SENTENCE_PATTERN_LABELS[c.pattern]}（${c.pattern}）`,
    text: c.text,
    connector: c.connector ?? '',
    parts: c.parts.map((p) => ({
      roleLabel: `${GRAMMAR_PART_LABELS[p.role]}（${p.role}）`,
      text: p.text,
      keyword: p.keyword,
      note: p.note,
    })),
    modifiers: c.modifiers.map((m) => ({
      roleLabel: GRAMMAR_MODIFIER_LABELS[m.role],
      text: m.text,
      modifies: m.modifies,
      note: m.note,
    })),
  }))
}

function readingChunksOf(k: Extract<ArticleDetail['tips'], { schemaVersion: 1 }>): ReadingChunkView[] {
  const chunks = k.reading.chunks
  return chunks.map((chunk, i) => {
    const notes: string[] = []
    if (chunk.stress.length > 0) notes.push(`${COPY.messages.pages.sentenceSentenceView.readingChunksOf}${chunk.stress.join('、')}`)
    if (chunk.weak.length > 0) notes.push(`${COPY.messages.pages.sentenceSentenceView.readingChunksOf2}${chunk.weak.map((w) => `${w.text} ${w.say}`).join('；')}`)
    for (const s of chunk.sound) {
      const label = READING_SOUND_LABELS[s.type]
      const note = s.note ? `（${s.note}）` : ''
      notes.push(`${label}：${s.between[0]}‿${s.between[1]}，${s.say}${note}`)
    }
    notes.push(i === chunks.length - 1 ? COPY.messages.pages.sentenceSentenceView.readingChunksOf3 : COPY.messages.pages.sentenceSentenceView.readingChunksOf4)
    return { index: i + 1, text: chunk.text, meaning: chunk.meaning, notes }
  })
}

function lexisOf(k: Extract<ArticleDetail['tips'], { schemaVersion: 1 }>): LexisItemView[] {
  return k.lexis.map((item) => ({
    kindLabel: LEXIS_KIND_LABELS[item.kind],
    text: item.text,
    meaning: item.meaning,
    usage: item.usage,
    pattern: item.pattern ?? '',
  }))
}
