import { randomUUID } from 'node:crypto'

import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import {
  VOCAB_EXTRA_LIMIT,
  VOCAB_REVIEW_LIMIT,
  VOCAB_REWARD_DAILY_WORDS,
  VOCAB_REWARD_PER_WORD,
  cleanVocabWord,
  dayStartUtc,
  easeFromStored,
  easeToStored,
  pickVocabOptions,
  reviewRewardOf,
  srsNext,
  srsQualityOf,
  today,
  type DictEntryView,
  type VocabCandidate,
  type VocabItem,
  type VocabReviewCard,
  type VocabReviewResult,
  type VocabSummaryResponse,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles, dictEntries, vocabReviews, vocabWords } from '../db/schema'
import { lookupDictEntry, saveDictEntry } from './dict'
import { grantVocabReviewCookies } from './cookies'

/**
 * ⭐⭐ **生词本 + SM-2 复习**（prd §7.12）。
 *
 * ## 一句话
 *
 * 一个用户一个词一行（`vocab_words`），每次答题记一条流水（`vocab_reviews`）；
 * 记忆曲线的算术在 `shared/srs.ts`（纯函数），这里只做「读 → 算 → 写」。
 *
 * ## 几个刻意的决定
 *
 * · **只存单词**，不存来源句子（用户 2026-12-14 定）—— 复习卡不回答"出自哪句"。
 * · **加入即到期**（`due_at = now`）：用户刚收的词马上就能复习，不用等明天。
 * · **选项在服务端生成**（不在端上各挑各的）：同一张卡在两种设备上题面一致，
 *   干扰项也从同一份池子里来。
 * · **奖励只认「到期 + 答对」**：提前复习答对也更新曲线，但不发饼干（防刷）。
 * · **重试幂等**：5 秒内对同一个词的第二次提交视为同一张卡的重试，
 *   返回上一次结果，不重复推进间隔（网络超时后客户端会重试）。
 *
 * ⚠️ 写入所有权：本文件只写 `vocab_words` / `vocab_reviews`；
 *    `cookie_ledger` / `users.cookies` 一律交给 `services/cookies.ts`
 *    （`grantVocabReviewCookies`），domain-write-guard 在钉这条。
 */

/** 正文词表池的缓存时间（新句入库后最多 5 分钟进池） */
const ARTICLE_POOL_TTL_MS = 5 * 60_000

export class VocabInvalidWordError extends Error {}
export class VocabUnknownWordError extends Error {}

type VocabularyRow = typeof vocabWords.$inferSelect
type DictRow = typeof dictEntries.$inferSelect

function dayStart(now: Date): Date {
  /** 与能量/饼干同一套自然日（北京时间），不是 UTC 日 */
  return dayStartUtc(today(now))
}

function countOf(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

async function dueCountOf(userId: number, tx: Executor = db, now: Date = new Date()): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`COUNT(*)` })
    .from(vocabWords)
    .where(
      and(
        eq(vocabWords.userId, userId),
        eq(vocabWords.mastered, false),
        lte(vocabWords.dueAt, now),
      ),
    )
  return countOf(row?.n)
}

/** 今天已经发过饼干的**词数**（不是饼干数） */
async function rewardedWordsToday(userId: number, tx: Executor = db, now: Date = new Date()): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`COUNT(*)` })
    .from(vocabReviews)
    .where(
      and(
        eq(vocabReviews.userId, userId),
        gte(vocabReviews.reviewedAt, dayStart(now)),
        sql`${vocabReviews.reward} > 0`,
      ),
    )
  return countOf(row?.n)
}

async function todayEarned(userId: number, tx: Executor = db, now: Date = new Date()): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`COALESCE(SUM(${vocabReviews.reward}), 0)` })
    .from(vocabReviews)
    .where(and(eq(vocabReviews.userId, userId), gte(vocabReviews.reviewedAt, dayStart(now))))
  return countOf(row?.n)
}

function entryOf(row: DictRow | undefined): DictEntryView | null {
  if (!row) return null
  return {
    word: row.word,
    headword: row.headword || row.word,
    phonetic: { us: row.phoneticUs, uk: row.phoneticUk },
    senses: row.senses ?? [],
    variants: row.variants ?? [],
    examples: row.examples ?? [],
    mnemonics: row.mnemonics ?? [],
    aiDefinition: row.aiDefinition ?? '',
    source: row.source === 'article' ? 'article' : 'youdao',
    fetchedAt: row.fetchedAt.getTime(),
  }
}

function itemOf(row: VocabularyRow, entry: DictEntryView | null): VocabItem {
  return {
    word: row.word,
    headword: row.headword || entry?.headword || row.word,
    phonetic: entry?.phonetic ?? { us: '', uk: '' },
    meaning: entry?.senses?.[0] ?? '',
    mastered: row.mastered,
    dueAt: row.dueAt.getTime(),
    intervalDays: row.intervalDays,
    repetitions: row.repetitions,
    lapses: row.lapses,
    createdAt: row.createdAt.getTime(),
  }
}

/** 给一组词取词典条目（一条 SQL，不是 N 条） */
async function entriesOf(words: string[], tx: Executor = db): Promise<Map<string, DictRow>> {
  if (words.length === 0) return new Map()
  const rows = await tx.select().from(dictEntries).where(inArray(dictEntries.word, words))
  return new Map(rows.map((r) => [r.word, r]))
}

/* ------------------------------------------------------------------ */
/* 读                                                                  */
/* ------------------------------------------------------------------ */

/** 这个词在不在我的生词本里（词卡按钮的状态） */
export async function vocabStatus(
  userId: number,
  raw: string,
): Promise<{ word: string; added: boolean; mastered: boolean }> {
  const word = cleanVocabWord(raw)
  if (!word) return { word: '', added: false, mastered: false }
  const [row] = await db
    .select({ mastered: vocabWords.mastered })
    .from(vocabWords)
    .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
    .limit(1)
  return { word, added: Boolean(row), mastered: Boolean(row?.mastered) }
}

/**
 * 生词本列表 —— **到期 → 以后到期 → 已掌握**。
 * 每组内部：到期/以后按 dueAt 升序；已掌握按加入时间倒序。
 */
export async function listVocab(userId: number, now: Date = new Date()): Promise<{
  items: VocabItem[]
  total: number
  dueCount: number
  masteredCount: number
}> {
  const rows = await db.select().from(vocabWords).where(eq(vocabWords.userId, userId))
  const entries = await entriesOf(rows.map((r) => r.word))
  const nowMs = now.getTime()
  const sorted = [...rows].sort((a, b) => {
    const am = a.mastered ? 1 : 0
    const bm = b.mastered ? 1 : 0
    if (am !== bm) return am - bm
    if (!am) {
      const ad = a.dueAt.getTime() <= nowMs
      const bd = b.dueAt.getTime() <= nowMs
      if (ad !== bd) return ad ? -1 : 1
      if (a.dueAt.getTime() !== b.dueAt.getTime()) return a.dueAt.getTime() - b.dueAt.getTime()
    }
    return b.createdAt.getTime() - a.createdAt.getTime()
  })
  const items = sorted.map((r) => itemOf(r, entryOf(entries.get(r.word))))
  return {
    items,
    total: rows.length,
    dueCount: items.filter((i) => !i.mastered && i.dueAt <= nowMs).length,
    masteredCount: items.filter((i) => i.mastered).length,
  }
}

/** 顶部汇总（用户面板的红点只拉这个，不拉整个列表） */
export async function vocabSummary(userId: number, now: Date = new Date()): Promise<VocabSummaryResponse> {
  const rows = await db
    .select({ mastered: vocabWords.mastered, dueAt: vocabWords.dueAt })
    .from(vocabWords)
    .where(eq(vocabWords.userId, userId))
  const nowMs = now.getTime()
  return {
    total: rows.length,
    dueCount: rows.filter((r) => !r.mastered && r.dueAt.getTime() <= nowMs).length,
    masteredCount: rows.filter((r) => r.mastered).length,
    todayEarned: await todayEarned(userId, db, now),
    dailyCapWords: VOCAB_REWARD_DAILY_WORDS,
    rewardPerWord: VOCAB_REWARD_PER_WORD,
  }
}

/* ------------------------------------------------------------------ */
/* 写：加入 / 移出 / 已掌握                                            */
/* ------------------------------------------------------------------ */

/**
 * 加入生词本（幂等）。
 *
 * ⚠️ **必须能查到词条才允许加入**：没有释义的卡片没法复习。
 *    查词失败（有道挂了、词也不在当前正文里）→ `VocabUnknownWordError`。
 */
export interface AddVocabOptions {
  /** 测试注入：替换有道拉取 */
  fetcher?: (word: string) => Promise<unknown>
  now?: Date
  /** 词卡所在句子 —— 有道失败时用它正文词表兜底（不存进生词本） */
  articleId?: string
}

export async function addVocabWord(
  userId: number,
  raw: string,
  opts: AddVocabOptions = {},
): Promise<{ word: string; added: boolean }> {
  const word = cleanVocabWord(raw)
  if (!word) throw new VocabInvalidWordError('词形不合法')

  const [existing] = await db
    .select({ word: vocabWords.word })
    .from(vocabWords)
    .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
    .limit(1)
  if (existing) return { word, added: false }

  const entry = await lookupDictEntry(word, {
    ...(opts.fetcher ? { fetcher: opts.fetcher } : {}),
    ...(opts.articleId ? { articleId: opts.articleId } : {}),
  })
  if (!entry) throw new VocabUnknownWordError('词典里没有这个词')
  /**
   * ⚠️ 正文兜底（只有音标 + 句中释义）也要落一行，否则复习卡会因为
   *    "查不到词条"而永远跳过这个词。下次查词时 `lookupDictEntry` 会再问有道并升级。
   */
  if (entry.source === 'article') await saveDictEntry(entry)

  const now = opts.now ?? new Date()
  try {
    await db.insert(vocabWords).values({
      userId,
      word,
      headword: entry.headword,
      /** ⭐ 加入即到期：刚收的词马上能复习 */
      dueAt: now,
    })
  } catch (err) {
    /** 并发下唯一键会拦第二条 —— 那也算"已经在里面了" */
    if ((err as { code?: string })?.code === 'ER_DUP_ENTRY') return { word, added: false }
    throw err
  }
  return { word, added: true }
}

export async function removeVocabWord(userId: number, raw: string): Promise<boolean> {
  const word = cleanVocabWord(raw)
  if (!word) return false
  const [row] = await db
    .select({ id: vocabWords.id })
    .from(vocabWords)
    .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
    .limit(1)
  if (!row) return false
  /** 复习流水按 vocab_id 级联删（见 schema） */
  await db.delete(vocabWords).where(eq(vocabWords.id, row.id))
  return true
}

/**
 * 标 / 取消「已掌握」。
 *
 * ⚠️ 取消掌握时 `due_at` 拉回 now —— 否则它可能是一个月前的时间，
 *    用户点回来却看不到它排在"今天到期"里。
 */
export async function setVocabMastered(
  userId: number,
  raw: string,
  mastered: boolean,
  now: Date = new Date(),
): Promise<boolean> {
  const word = cleanVocabWord(raw)
  if (!word) return false
  const [row] = await db
    .select({ id: vocabWords.id })
    .from(vocabWords)
    .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
    .limit(1)
  if (!row) return false
  await db
    .update(vocabWords)
    .set({ mastered, ...(mastered ? {} : { dueAt: now }) })
    .where(eq(vocabWords.id, row.id))
  return true
}

/* ------------------------------------------------------------------ */
/* 复习卡：池子 / 选项 / 会话                                          */
/* ------------------------------------------------------------------ */

/** 正文词表的干扰项池（`articles.words`）—— 有缓存，5 分钟 */
let articlePoolCache: { at: number; items: VocabCandidate[] } | null = null

async function articleWordPool(): Promise<VocabCandidate[]> {
  const now = Date.now()
  if (articlePoolCache && now - articlePoolCache.at < ARTICLE_POOL_TTL_MS) return articlePoolCache.items
  const rows = await db
    .select({ words: articles.words })
    .from(articles)
    .where(eq(articles.isActive, true))
  const seen = new Set<string>()
  const items: VocabCandidate[] = []
  for (const row of rows) {
    for (const w of Array.isArray(row.words) ? row.words : []) {
      const word = cleanVocabWord(w?.text ?? '')
      if (!word || seen.has(word)) continue
      seen.add(word)
      items.push({ word, ...(w?.meaning ? { meaning: w.meaning } : {}) })
    }
  }
  articlePoolCache = { at: now, items }
  return items
}

/**
 * 干扰项池：本人词库 → 全局词典缓存 → 正文词表。
 * 前面的优先级高（同一个人正在学的词最像干扰项），后面只负责把池子撑大。
 */
async function optionPool(userId: number): Promise<VocabCandidate[]> {
  const own = await db
    .select({ word: vocabWords.word, senses: dictEntries.senses })
    .from(vocabWords)
    .leftJoin(dictEntries, eq(vocabWords.word, dictEntries.word))
    .where(eq(vocabWords.userId, userId))
  const cached = await db
    .select({ word: dictEntries.word, senses: dictEntries.senses })
    .from(dictEntries)
    .orderBy(desc(dictEntries.fetchedAt))
    .limit(400)
  const fromArticles = await articleWordPool()

  const byWord = new Map<string, VocabCandidate>()
  const add = (word: string, meaning?: string): void => {
    const w = cleanVocabWord(word)
    if (!w || byWord.has(w)) return
    byWord.set(w, { word: w, ...(meaning ? { meaning } : {}) })
  }
  for (const r of own) add(r.word, r.senses?.[0])
  for (const r of cached) add(r.word, r.senses?.[0])
  for (const r of fromArticles) add(r.word, r.meaning)
  return [...byWord.values()]
}

function cardOf(row: VocabularyRow, entry: DictEntryView, pool: VocabCandidate[]): VocabReviewCard {
  return {
    word: row.word,
    headword: row.headword || entry.headword,
    phonetic: entry.phonetic,
    /** 卡片正面只画前两条（端侧按 VOCAB_CARD_MAX_SENSES 截），背面要看全部 */
    senses: entry.senses,
    variants: entry.variants,
    examples: entry.examples,
    mnemonics: entry.mnemonics,
    options: pickVocabOptions(row.word, entry.senses?.[0] ?? '', pool),
  }
}

export interface VocabSession {
  mode: 'due' | 'extra'
  cards: VocabReviewCard[]
  dueCount: number
  todayEarned: number
  dailyCapWords: number
  rewardPerWord: number
}

/**
 * 取一次复习会话。
 *
 * · `mode=due`：只取**已到期**的词（上限 20）—— 只有这种发饼干；
 * · `mode=extra`：今天没有到期的词时的兜底，随机取 10 个（**不发饼干**）。
 *
 * ⚠️ 词条缺失（词典缓存被清过）的词**跳过不考**：没有释义的卡没法答，
 *    但它仍然留在生词本里，等下次查词补回词条。
 */
export async function reviewSession(
  userId: number,
  mode: 'due' | 'extra',
  now: Date = new Date(),
): Promise<VocabSession> {
  const limit = mode === 'due' ? VOCAB_REVIEW_LIMIT : VOCAB_EXTRA_LIMIT
  const base = mode === 'due'
    ? db
        .select()
        .from(vocabWords)
        .where(
          and(
            eq(vocabWords.userId, userId),
            eq(vocabWords.mastered, false),
            lte(vocabWords.dueAt, now),
          ),
        )
        .orderBy(asc(vocabWords.dueAt))
        .limit(limit)
    : db
        .select()
        .from(vocabWords)
        .where(and(eq(vocabWords.userId, userId), eq(vocabWords.mastered, false)))
        .orderBy(sql`RAND()`)
        .limit(limit)
  const rows = await base

  const entries = await entriesOf(rows.map((r) => r.word))
  const pool = await optionPool(userId)
  const cards: VocabReviewCard[] = []
  for (const row of rows) {
    const entry = entryOf(entries.get(row.word))
    if (!entry) continue
    cards.push(cardOf(row, entry, pool))
  }

  return {
    mode,
    cards,
    dueCount: await dueCountOf(userId, db, now),
    todayEarned: await todayEarned(userId, db, now),
    dailyCapWords: VOCAB_REWARD_DAILY_WORDS,
    rewardPerWord: VOCAB_REWARD_PER_WORD,
  }
}

/* ------------------------------------------------------------------ */
/* 复习：提交一次答案                                                  */
/* ------------------------------------------------------------------ */

/**
 * ⭐ 提交一次答题 —— **正确答案与饼干都以服务端为准**。
 *
 * 端侧只传 `chosen`（选了哪个词）、`elapsedMs`（用时）与 `attemptId`（幂等键）；
 * 对错由这里比，所以改前端也刷不出饼干。
 *
 * ⚠️ **重试幂等只认 `attemptId`**（而不是"几秒内算重试"）：
 *    时间窗口会把用户 5 秒内的第二次**正常**复习也当成重试（滑到过：
 *    标记已掌握又取消、然后立刻复习，返回的是上一次的结果）。
 *    同一个 attemptId 只落一行；重试直接回放那一行。
 *
 * @returns null = 这个词不在生词本里（调用方回 404）
 */
export interface ReviewVocabInput {
  chosen: string
  /** 答题用时（毫秒）；只影响质量分 */
  elapsedMs?: number
  /** due = 到期复习（发饼干）；extra = 随便复习（不发） */
  mode?: 'due' | 'extra'
  /** 端侧幂等键：同一张卡的所有重试复用同一个值 */
  attemptId?: string
}

export async function reviewVocabWord(
  userId: number,
  raw: string,
  input: ReviewVocabInput,
  now: Date = new Date(),
): Promise<VocabReviewResult | null> {
  const word = cleanVocabWord(raw)
  if (!word) return null
  const chosenWord = cleanVocabWord(input.chosen)
  const mode = input.mode === 'extra' ? 'extra' : 'due'

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(vocabWords)
      .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
      .for('update')
      .limit(1)
    if (!row) return null

    /** ⚠️ 幂等键：同一张卡的重试只落一行（见函数头） */
    const requestedAttempt = String(input.attemptId ?? '').trim().slice(0, 64)
    let attemptId = requestedAttempt || randomUUID()
    const [prior] = await tx
      .select()
      .from(vocabReviews)
      .where(and(eq(vocabReviews.userId, userId), eq(vocabReviews.attemptId, attemptId)))
      .for('update')
      .limit(1)
    if (prior && prior.word === row.word) {
      return {
        word: row.word,
        correct: Boolean(prior.correct),
        reward: Number(prior.reward ?? 0),
        nextDueAt: row.dueAt.getTime(),
        intervalDays: row.intervalDays,
        ease: easeFromStored(row.ease),
        repetitions: row.repetitions,
        lapses: row.lapses,
        dueRemaining: await dueCountOf(userId, tx, now),
      }
    }
    /** 同一个 id 被拿去答了另一个词（端侧 bug）—— 不能回放别人的结果，换一个新 id */
    if (prior) attemptId = randomUUID()

    const correct = chosenWord === row.word
    const quality = srsQualityOf(correct, input.elapsedMs)
    const next = srsNext(
      {
        ease: easeFromStored(row.ease),
        intervalDays: row.intervalDays,
        repetitions: row.repetitions,
        lapses: row.lapses,
      },
      quality,
      now.getTime(),
    )
    /** ⚠️ 只有「到期复习」发饼干；「随便复习」即使撞上到期词也不发（prd §7.12） */
    const wasDue = mode === 'due' && !row.mastered && row.dueAt.getTime() <= now.getTime()

    let reward = 0
    if (wasDue && correct) {
      const used = await rewardedWordsToday(userId, tx, now)
      const amount = reviewRewardOf({ due: true, correct: true, rewardedWordsToday: used })
      if (amount > 0) {
        /** ⭐ 日上限与"同词同日只发一次"由 cookies.ts 原子判（见那里的说明） */
        reward = await grantVocabReviewCookies(tx, {
          userId,
          word: row.word,
          day: today(now),
          amount,
          dailyWords: VOCAB_REWARD_DAILY_WORDS,
        })
      }
    }

    const ease = easeToStored(next.state.ease)
    await tx
      .update(vocabWords)
      .set({
        ease,
        intervalDays: next.state.intervalDays,
        repetitions: next.state.repetitions,
        lapses: next.state.lapses,
        dueAt: new Date(next.dueAt),
        lastReviewedAt: now,
      })
      .where(eq(vocabWords.id, row.id))

    await tx.insert(vocabReviews).values({
      userId,
      vocabId: row.id,
      word: row.word,
      attemptId,
      correct,
      quality: next.quality,
      elapsedMs:
        Number.isFinite(input.elapsedMs) && input.elapsedMs !== undefined
          ? Math.max(0, Math.floor(Number(input.elapsedMs)))
          : null,
      intervalBefore: row.intervalDays,
      intervalAfter: next.state.intervalDays,
      easeAfter: ease,
      reward,
      reviewedAt: now,
    })

    return {
      word: row.word,
      correct,
      reward,
      nextDueAt: next.dueAt,
      intervalDays: next.state.intervalDays,
      ease: next.state.ease,
      repetitions: next.state.repetitions,
      lapses: next.state.lapses,
      dueRemaining: await dueCountOf(userId, tx, now),
    }
  })
}
