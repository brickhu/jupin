import { and, eq, sql } from 'drizzle-orm'
import {
  alignWordScores,
  lexicalWordsOf,
  type WordScore,
  type WordStatsResponse,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles, submissions, userWordStats } from '../db/schema'
import { countedAsRecord } from './record-rule'

/**
 * ⭐ **单词统计**（prd §7.15，用户 2026-12-29 定）—— 用户在所有已确认朗读里：
 *    读过的单词、累计读过多少次、平均得分。
 *
 * ⚠️ 口径只在这里算一次：
 *    · 一份成绩单先按 `alignWordScores` 对齐到**原句词位**（引擎会多读/少读词，
 *      按下标硬套会把后面的词全部算错）；原句没有的插入词、没对上的词都不计。
 *    · 先由共享的 `lexicalWordsOf` 把每个发音单元展开成语义词（`it's` → `it` + `is`、
 *      `I'm` → `i` + `am`、`don't` → `do` + `not`）；只有单元级词分时，同一原 token
 *      展开出的几个语法词共享该单元的词分，各计 1 次。
 *    · 语法词再用 `normalizeLexicalWord` 的同样规则归一（小写、保留词内撇号与连字符、
 *      保留屈折形）；`its` 是独立词，`O'Brien` 不拆。音频 token / 对齐下标不变。
 *    · 漏读（`dp = omission`）**不读**：不计次数、不进 `scoreSum`；
 *      真正读过但读错（dp=mispronunciation、score 低）仍然计次数与真实分数。
 *    · 纯标点 / 不含字母的发音单元（`2024` / `—`）不产语法词。
 *    · 同一句里同一个词出现两次，就计两次（两次都是真实读过的词位）。
 *
 * ⚠️ 数据是 `submissions.word_scores` 的派生汇总：确认时增量写 `user_word_stats`，
 *    历史用 `backfillWordStats` 按用户重建（先清该用户旧行再写精确累计，不会重复累加，
 *    也不会留下旧口径的旧词形行）。
 */

export interface WordStatDelta {
  /** 归一化后的词形 */
  word: string
  /** 这份成绩单里读到这个词的次数 */
  count: number
  /** 这些词位的逐词分之和（0–100/次） */
  scoreSum: number
}

/**
 * ⭐ 把**一份**成绩单的逐词分变成按词聚合的增量。
 *    纯函数：不查库、不联网，单测直接喂输入。
 */
export function wordStatDeltasOf(
  refText: string,
  wordScores: WordScore[] | null | undefined,
): WordStatDelta[] {
  if (!Array.isArray(wordScores) || wordScores.length === 0) return []
  const aligned = alignWordScores(
    refText,
    wordScores.map((w) => String(w?.word ?? '')),
  )
  const occurrences = lexicalWordsOf(refText)
  const agg = new Map<string, { count: number; scoreSum: number }>()
  for (const occurrence of occurrences) {
    const j = aligned[occurrence.tokenIndex]
    if (j === null || j === undefined) continue
    const scored = wordScores[j]
    if (!scored) continue
    /** ⚠️ 漏读不是"读过"：引擎会给漏掉的词一条 score=0 / dp=omission 的记录 */
    if (scored.dp === 'omission') continue
    const score = Number(scored.score)
    if (!Number.isFinite(score)) continue
    const word = occurrence.word
    if (!word) continue
    const cur = agg.get(word) ?? { count: 0, scoreSum: 0 }
    cur.count += 1
    cur.scoreSum += Math.min(100, Math.max(0, score))
    agg.set(word, cur)
  }
  return [...agg.entries()].map(([word, v]) => ({ word, count: v.count, scoreSum: v.scoreSum }))
}

export interface WordStatAggregateRow {
  word: string
  count: number
  scoreSum: number
}

/**
 * ⭐ 数据库行 → 接口响应：算平均分（一位小数）并排序。
 *    排序 = 平均分从低到高（薄弱词优先）→ 次数多在前 → 词形升序（稳定，不随插入顺序跳）。
 */
export function toWordStatsResponse(rows: WordStatAggregateRow[]): WordStatsResponse {
  const valid = rows
    .filter((r) => Number.isFinite(r.count) && r.count > 0 && Number.isFinite(r.scoreSum))
    .map((r) => ({
      row: { word: String(r.word), count: Math.trunc(r.count), scoreSum: r.scoreSum },
      avg: r.scoreSum / r.count,
    }))
  valid.sort(
    (a, b) =>
      a.avg - b.avg ||
      b.row.count - a.row.count ||
      a.row.word.localeCompare(b.row.word),
  )
  const items = valid.map(({ row, avg }) => ({
    word: row.word,
    count: row.count,
    averageScore: Math.round(avg * 10) / 10,
  }))
  return {
    totalWords: items.length,
    totalReads: items.reduce((n, item) => n + item.count, 0),
    items,
  }
}

/** 读我的全部单词统计（不分页：词量级与生词本列表相当） */
export async function readWordStats(userId: number, tx: Executor = db): Promise<WordStatsResponse> {
  const rows = await tx
    .select({
      word: userWordStats.word,
      count: userWordStats.readCount,
      scoreSum: userWordStats.scoreSum,
    })
    .from(userWordStats)
    .where(eq(userWordStats.userId, userId))
  return toWordStatsResponse(
    rows.map((r) => ({
      word: r.word,
      count: Number(r.count ?? 0),
      scoreSum: Number(r.scoreSum ?? 0),
    })),
  )
}

/**
 * ⭐ 确认后累加这份成绩单的单词统计。
 *
 * ⚠️ 调用点在确认事务里、只对「首次确认 / 旧半确认恢复」走一次——
 *    所以这里直接 + 即可；历史回填与恢复重建分别走绝对值 upsert / `rebuildWordStatsForUser`。
 * @returns 实际计入的词次数（0 = 没有逐词分 / 没有可计词）
 */
export async function addWordStatsForSubmission(
  userId: number,
  articleId: string,
  wordScores: WordScore[] | null | undefined,
  /**
   * 传事务时必须与确认/结算同一个事务；不传会自己开事务。
   * ⚠️ 确认流程的增量更新只在事务里调用，失败时整笔确认回滚。
   */
  database?: Executor,
): Promise<number> {
  if (!Array.isArray(wordScores) || wordScores.length === 0) return 0
  const reader = database ?? db
  const [article] = await reader
    .select({ text: articles.text })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  const deltas = wordStatDeltasOf(article?.text ?? '', wordScores)
  if (deltas.length === 0) return 0
  const apply = async (database: Executor) => {
    for (const d of deltas) {
      await database
        .insert(userWordStats)
        .values({
          userId,
          word: d.word,
          readCount: d.count,
          scoreSum: d.scoreSum,
        })
        .onDuplicateKeyUpdate({
          set: {
            readCount: sql`${userWordStats.readCount} + ${d.count}`,
            scoreSum: sql`${userWordStats.scoreSum} + ${d.scoreSum}`,
          },
        })
    }
  }
  if (database) await apply(database)
  else await db.transaction(apply)
  return deltas.reduce((n, d) => n + d.count, 0)
}

/**
 * ⭐ 只读计算一个用户应有的单词统计（审计 / 重建共用，绝不写库）。
 *    口径与确认时增量写入完全同源：已确认 + lexicalWordsOf + alignWordScores。
 */
export async function expectedWordStatsForUser(
  userId: number,
  database: Executor = db,
): Promise<{ rows: WordStatAggregateRow[]; confirmedSubmissions: number }> {
  const rows = await database
    .select({
      wordScores: submissions.wordScores,
      text: articles.text,
    })
    .from(submissions)
    .leftJoin(articles, eq(articles.id, submissions.articleId))
    .where(and(eq(submissions.userId, userId), countedAsRecord()))

  const agg = new Map<string, { count: number; scoreSum: number }>()
  for (const row of rows) {
    if (!row.wordScores || !row.text) continue
    let scores: WordScore[]
    try {
      const parsed: unknown = JSON.parse(row.wordScores)
      if (!Array.isArray(parsed)) continue
      scores = parsed as WordScore[]
    } catch {
      continue
    }
    for (const d of wordStatDeltasOf(row.text, scores)) {
      const cur = agg.get(d.word) ?? { count: 0, scoreSum: 0 }
      cur.count += d.count
      cur.scoreSum += d.scoreSum
      agg.set(d.word, cur)
    }
  }

  return {
    rows: [...agg.entries()]
      .map(([word, v]) => ({ word, count: v.count, scoreSum: v.scoreSum }))
      .sort((a, b) => a.word.localeCompare(b.word)),
    confirmedSubmissions: rows.length,
  }
}

/**
 * ⭐ **按用户重算单词统计**（恢复历史半确认数据用）。
 *
 * 只看该用户已确认提交的 `word_scores`，先删该用户旧统计行、再写绝对值；
 * 重复运行结果相同。调用方负责事务与并发串行（确认流程持有用户行锁）。
 */
export async function rebuildWordStatsForUser(
  userId: number,
  database: Executor = db,
): Promise<number> {
  const { rows: expected, confirmedSubmissions } = await expectedWordStatsForUser(userId, database)

  await database.delete(userWordStats).where(eq(userWordStats.userId, userId))
  for (const row of expected) {
    await database.insert(userWordStats).values({
      userId,
      word: row.word,
      readCount: row.count,
      scoreSum: row.scoreSum,
    })
  }
  return confirmedSubmissions
}

export interface WordStatsBackfillResult {
  /** 扫到的已确认提交数 */
  totalSubmissions: number
  /** 真正算进统计的提交数 */
  aggregatedSubmissions: number
  /** 没有逐词分 / 没有原文 / JSON 坏掉而跳过的提交数 */
  skippedSubmissions: number
  users: number
  wordForms: number
  /** 这些用户的累计词次数之和 */
  reads: number
  applied: boolean
}

/**
 * ⭐ 历史回填 / 重算 —— 把所有已确认朗读重算成**绝对值**写回 `user_word_stats`。
 *
 * ⚠️ 默认只看不改（`apply=false`）；`--apply` 时**按用户重建**：在同一个事务里
 *    先删掉该用户的旧统计行、再写入精确累计值 —— 所以重复跑不会翻倍，
 *    词形口径改了（如缩写从整词改成按语法展开）也不会留下旧 key 造成同一个词出现两行。
 * ⚠️ 只删除算得到历史提交的那些用户的派生行（`WHERE user_id = ?`）；这张表没有手写数据。
 * ⚠️ 用 `countedAsRecord()` 作为唯一已确认判据；未确认 / 出分未确认都不进。
 */
export async function backfillWordStats(apply = false): Promise<WordStatsBackfillResult> {
  const rows = await db
    .select({
      userId: submissions.userId,
      wordScores: submissions.wordScores,
      text: articles.text,
    })
    .from(submissions)
    .leftJoin(articles, eq(articles.id, submissions.articleId))
    .where(countedAsRecord())

  let aggregatedSubmissions = 0
  let skippedSubmissions = 0
  const byUser = new Map<number, Map<string, { count: number; scoreSum: number }>>()
  for (const row of rows) {
    if (!row.wordScores || !row.text) {
      skippedSubmissions += 1
      continue
    }
    let scores: WordScore[]
    try {
      scores = JSON.parse(row.wordScores) as WordScore[]
    } catch {
      skippedSubmissions += 1
      continue
    }
    const deltas = wordStatDeltasOf(row.text, scores)
    if (deltas.length === 0) {
      skippedSubmissions += 1
      continue
    }
    aggregatedSubmissions += 1
    let words = byUser.get(row.userId)
    if (!words) {
      words = new Map()
      byUser.set(row.userId, words)
    }
    for (const d of deltas) {
      const cur = words.get(d.word) ?? { count: 0, scoreSum: 0 }
      cur.count += d.count
      cur.scoreSum += d.scoreSum
      words.set(d.word, cur)
    }
  }

  let wordForms = 0
  let reads = 0
  for (const words of byUser.values()) {
    wordForms += words.size
    for (const v of words.values()) reads += v.count
  }

  if (apply) {
    for (const [userId, words] of byUser) {
      await db.transaction(async (tx) => {
        await tx.delete(userWordStats).where(eq(userWordStats.userId, userId))
        for (const [word, v] of words) {
          await tx
            .insert(userWordStats)
            .values({ userId, word, readCount: v.count, scoreSum: v.scoreSum })
            .onDuplicateKeyUpdate({
              set: { readCount: v.count, scoreSum: v.scoreSum },
            })
        }
      })
    }
  }

  return {
    totalSubmissions: rows.length,
    aggregatedSubmissions,
    skippedSubmissions,
    users: byUser.size,
    wordForms,
    reads,
    applied: apply,
  }
}
