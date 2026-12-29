import { eq } from 'drizzle-orm'
import {
  readingPointsOf,
  type ArticleLevel,
  type ArticleWordItem,
  type ReadingPointsAward,
  type WordScore,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles } from '../db/schema'

/**
 * ⭐ **朗读积分取数**（prd §7.6a，用户 2026-12-30 定）——
 *    公式在 `@jushuo/shared/points.ts`（`readingPointsOf`），这里只负责把原文、难度与逐词分取出来。
 *
 * ⚠️ `submissions.word_scores` 是 JSON 文本；脏数据当「没有逐词分」，让公式走兜底而不是 500。
 * ⚠️ 文章原文 / 词表只用于对齐与音节 fallback，不存第二份快照（句子内容不可改）。
 */
export function parseWordScoresOf(raw: string | null | undefined): WordScore[] | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as WordScore[]) : null
  } catch {
    return null
  }
}

export interface ArticleScoringContext {
  text: string
  words: ArticleWordItem[] | null
  difficulty: ArticleLevel | null
}

/**
 * 一次结算需要的文章侧上下文：原文、词表、难度。
 * ⚠️ 积分和饼干都从这一份上下文取难度，保证同一把两处系数一致。
 */
export async function readArticleScoringContextOf(
  articleId: string,
  tx: Executor = db,
): Promise<ArticleScoringContext> {
  const [article] = await tx
    .select({ text: articles.text, words: articles.words, difficulty: articles.difficulty })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  return {
    text: article?.text ?? '',
    words: (article?.words ?? null) as ArticleWordItem[] | null,
    difficulty: (article?.difficulty ?? null) as ArticleLevel | null,
  }
}

/** 一次确认的朗读积分：句子得分 + 原文 / 词表 + 引擎逐词分 → 共享纯函数 */
export async function computeReadingPointsOf(input: {
  score: number
  articleId: string
  wordScores: WordScore[] | null | undefined
}, database: Executor = db): Promise<ReadingPointsAward> {
  const article = await readArticleScoringContextOf(input.articleId, database)
  return readingPointsOf({
    score: input.score,
    refText: article.text,
    articleWords: article.words,
    wordScores: input.wordScores ?? null,
    difficulty: article.difficulty,
  })
}
