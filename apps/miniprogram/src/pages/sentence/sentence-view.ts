/**
 * ⭐ 「句子详情」页的视图模型 —— **纯函数**，页面只把结果塞进 data。
 *
 * 单独放一个文件是为了能单测：页面文件本身会调 `Page()`，在 vitest 里跑不起来；
 * 而这一页最容易错的恰恰是几条口径：
 *   · 统计没拉到是 `null`（显示 `—`），**不是 0**；
 *   · `challenge` / `tips` 为空时那一块**不显示**（空串），不补默认文案；
 *   · 难度缺失（老正文）时**不补默认档位**。
 */
import { knownTagsOf } from '@jushuo/shared'
import type { ArticleDetail } from '@jushuo/shared'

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

/** 页面 data 的展示字段（页面再补 `navTop` / `loading` / `error`） */
export interface SentenceView {
  /** 主题色卡片的底色 / 字色（来自句子的 theme，缺失时按 id 推导） */
  bg: string
  fg: string
  text: string
  translation: string
  /** CEFR 档位（A1…C2）；'' = 内容里没有（老正文），不补默认值 */
  difficultyLabel: string
  tags: string[]
  words: SentenceWordView[]
  /** '' = 没有（整块不显示） */
  challenge: string
  /** ⭐ 学习建议（朗读 / 语法…）；空数组 = 整块不显示 */
  tips: Array<{ kind: 'reading' | 'grammar'; label: string; text: string }>
  /** 参与人数；'—' = 还没拉到 */
  participantsText: string
  /** 收藏人数；'—' = 还没拉到 */
  favoritesText: string
  /** ⭐ 封面（地址由页面解析后填入；空 = 没有封面） */
  coverUrl: string
  coverColor: string
  /** 署名文案（如 `Photo by X on Pixabay`）；空 = 不显示 */
  coverCredit: string
  /** 图库照片页（点署名可复制） */
  coverPageUrl: string
}

/**
 * 句重音 → 界面上的标签。
 *
 * ⚠️ `0`（普通）**不标**：一句里绝大多数词都是普通，每个都挂一枚「普通」只会把
 *    真正的重读 / 弱读落点淹掉。
 */
export function stressLabelOf(stress: number): string {
  if (stress === 1) return '重读'
  if (stress === -1) return '弱读'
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

  return {
    /** ⭐ 统一主题：页面底色 / 文字色都用 UnoCSS 的 page 那组变量，不跟句子 theme */
    bg: 'var(--tk-page, #ffffff)',
    fg: 'var(--tk-page-on, #131311)',
    text: String(detail.text ?? '').trim(),
    translation: String(detail.translation ?? '').trim(),
    difficultyLabel,
    /** ⭐ 只显示 12 个共鸣标签；老标签留在数据里，但不进前端 */
    tags: knownTagsOf(detail.tags),
    words,
    challenge: String(detail.challenge ?? '').trim(),
    /**
     * ⭐ 学习建议：**两种 kind 都显示**（朗读 / 语法），各自一个小标题。
     * ⚠️ 空文本条目丢掉；全空 ⇒ 这一块不显示（不补默认文案）。
     */
    tips: (detail.tips ?? [])
      .map((t) => ({
        kind: t.kind,
        label: t.kind === 'grammar' ? '语法建议' : '朗读建议',
        text: String(t.text ?? '').trim(),
      }))
      .filter((t) => t.text !== ''),
    participantsText: countText(stats.participants),
    favoritesText: countText(stats.favorites),
    coverUrl: '',
    coverColor: detail.cover?.color ?? '',
    coverCredit: detail.cover
      ? 'Photo by ' + detail.cover.photographer.name + ' on ' + (detail.cover.source === 'pixabay' ? 'Pixabay' : detail.cover.source === 'pexels' ? 'Pexels' : 'Unsplash')
      : '',
    coverPageUrl: detail.cover?.pageUrl ?? '',
  }
}
