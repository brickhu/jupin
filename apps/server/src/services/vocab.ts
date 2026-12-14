import { randomUUID } from 'node:crypto'

import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import {
  VOCAB_EXTRA_LIMIT,
  VOCAB_REVIEW_LIMIT,
  VOCAB_REVIEW_REWARD_MAX,
  capVocabRewardByDaily,
  cleanVocabWord,
  dayStartUtc,
  easeFromStored,
  easeToStored,
  pickVocabOptions,
  planVocabReward,
  srsNext,
  srsQualityOf,
  today,
  type DictEntryView,
  type VocabCandidate,
  type VocabExamState,
  type VocabItem,
  type VocabReviewCard,
  type VocabReviewResult,
  type VocabSessionSettleResult,
  type VocabSummaryResponse,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import { articles, cookieLedger, dictEntries, users, vocabExams, vocabReviews, vocabWords } from '../db/schema'
import { lookupDictEntry } from './dict'
import { dictAudioRefsOfKeys } from './dict-audio'
import { grantVocabSessionCookies } from './cookies'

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
 * · **小考周期**：新词加入时若小考待完成 → 立刻加入本次（`due_at = now`）；
 *   若刚完成小考、等下一场 → `due_at = nextExamAt`（下次小考）；见 vocabExamStateOf。
 * · **选项在服务端生成**（不在端上各挑各的）：同一张卡在两种设备上题面一致，
 *   干扰项也从同一份池子里来。
 * · **饼干整场结束后一次性下发**（用户 2026-12-14 定）：答题只记 `was_due`，
 *   结算时按 sessionId 把这一场捞出来，统一算、统一入账（`settleVocabReviewSession`）。
 * · **重试幂等**：`attemptId` 是同一张卡的重试键；重试不重复推进曲线。
 * · **一场一个 `sessionId`**：答题与结算都带上它，账本按它一场只发一次。
 *
 * ⚠️ 写入所有权：本文件只写 `vocab_words` / `vocab_reviews`；
 *    `cookie_ledger` / `users.cookies` 一律交给 `services/cookies.ts`
 *    （`grantVocabSessionCookies`），domain-write-guard 在钉这条。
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

/**
 * ⭐ **本次小考状态**（用户 2026-12-14 定）——
 *   · 最近一场小考完成后 24h 内：`completed`，数字 = 刚完成的小考词数，nextExamAt = 完成 + 24h；
 *   · 没有小考记录 / 已过 nextExamAt：`pending`，数字 = 本次待考词数（dueCount）；
 *   · `serverNow` 给端侧算倒计时，避免手机时钟不准。
 */
export async function vocabExamStateOf(
  userId: number,
  tx: Executor = db,
  now: Date = new Date(),
): Promise<VocabExamState> {
  const [last] = await tx
    .select({ wordCount: vocabExams.wordCount, nextExamAt: vocabExams.nextExamAt })
    .from(vocabExams)
    .where(eq(vocabExams.userId, userId))
    .orderBy(desc(vocabExams.completedAt))
    .limit(1)
  const nowMs = now.getTime()
  if (last && last.nextExamAt.getTime() > nowMs) {
    return {
      phase: 'completed',
      count: last.wordCount,
      nextExamAt: last.nextExamAt.getTime(),
      serverNow: nowMs,
    }
  }
  return {
    phase: 'pending',
    count: await dueCountOf(userId, tx, now),
    nextExamAt: null,
    serverNow: nowMs,
  }
}

/**
 * 新词 / 取消已掌握时该排到哪次小考：
 *   · 小考待完成 → 立刻加入本次（dueAt = now）；
 *   · 刚完成小考、等下一场 → 排到 nextExamAt（不改变已完成数字）。
 */
function examDueAtOf(exam: VocabExamState, now: Date): Date {
  return exam.phase === 'completed' && exam.nextExamAt !== null ? new Date(exam.nextExamAt) : now
}

/**
 * 今天靠生词复习拿到的饼干总数 —— 从**账本**汇总（不是 `vocab_reviews.reward`）。
 * 新规则按“场 + 正确率”发放，不再把奖励摊到每个词上；
 * 一笔会话一份账本（`reason=vocab_review_session`），所以账本才是唯一真相。
 */
async function todayEarned(userId: number, tx: Executor = db, now: Date = new Date()): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`COALESCE(SUM(${cookieLedger.delta}), 0)` })
    .from(cookieLedger)
    .where(
      and(
        eq(cookieLedger.userId, userId),
        eq(cookieLedger.reason, 'vocab_review_session'),
        gte(cookieLedger.createdAt, dayStart(now)),
      ),
    )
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
    audio: dictAudioRefsOfKeys(row.audioUsKey, row.audioUkKey),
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
  exam: VocabExamState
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
    exam: await vocabExamStateOf(userId, db, now),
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
    exam: await vocabExamStateOf(userId, db, now),
  }
}

/* ------------------------------------------------------------------ */
/* 写：加入 / 移出 / 已掌握                                            */
/* ------------------------------------------------------------------ */

/**
 * 加入生词本（幂等）。
 *
 * ⚠️ **必须能查到词条才允许加入**：没有释义的卡片没法复习。
 *    查词失败（有道挂了 / 没收录）→ `VocabUnknownWordError`。
 */
export interface AddVocabOptions {
  /** 测试注入：替换有道拉取 */
  fetcher?: (word: string) => Promise<unknown>
  now?: Date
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

  const entry = await lookupDictEntry(
    word,
    opts.fetcher ? { fetcher: opts.fetcher } : {},
  )
  if (!entry) throw new VocabUnknownWordError('词典里没有这个词')

  const now = opts.now ?? new Date()
  try {
    await db.insert(vocabWords).values({
      userId,
      word,
      headword: entry.headword,
      /** ⭐ 小考待完成 → 立刻计入本次；刚完成 → 排到 nextExamAt（下次小考） */
      dueAt: examDueAtOf(await vocabExamStateOf(userId, db, now), now),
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
 * ⚠️ 取消掌握时也按小考周期排：待完成 → 进本次；刚完成 → 排到 nextExamAt，
 *    不改变「已完成」时的大数字。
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
  const dueAt = mastered
    ? undefined
    : examDueAtOf(await vocabExamStateOf(userId, db, now), now)
  await db
    .update(vocabWords)
    .set({ mastered, ...(dueAt ? { dueAt } : {}) })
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
    audio: entry.audio,
    options: pickVocabOptions(row.word, entry.senses?.[0] ?? '', pool),
  }
}

export interface VocabSession {
  mode: 'due' | 'extra'
  cards: VocabReviewCard[]
  dueCount: number
  todayEarned: number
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
  const exam = await vocabExamStateOf(userId, db, now)
  const limit = mode === 'due' ? VOCAB_REVIEW_LIMIT : VOCAB_EXTRA_LIMIT
  /**
   * ⭐ 刚完成小考、等下一场的 24h 里，到期词先压着 —— 不能重新进一场 due 小考；
   *    随机抽查（extra）不受影响；到 nextExamAt 后自动放出来。
   */
  const blocked = mode === 'due' && exam.phase === 'completed'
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
  const rows = blocked ? [] : await base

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
  /** due = 到期复习（进结算）；extra = 随便复习（不进结算） */
  mode?: 'due' | 'extra'
  /** 端侧幂等键：同一张卡的所有重试复用同一个值 */
  attemptId?: string
  /** 这一场复习的 id（结算时按它把整场捞出来；端侧在取卡时生成） */
  sessionId?: string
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
    /**
     * ⚠️ 这里**不发饼干**：只有「到期 + 答对」才有资格，但发放要等**整场复习结束**
     *    （用户 2026-12-14 定）。`wasDue` 落进流水，结算时按它 + correct 一起算。
     */
    const wasDue = mode === 'due' && !row.mastered && row.dueAt.getTime() <= now.getTime()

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
      sessionId: String(input.sessionId ?? '').trim().slice(0, 64) || null,
      correct,
      wasDue,
      quality: next.quality,
      elapsedMs:
        Number.isFinite(input.elapsedMs) && input.elapsedMs !== undefined
          ? Math.max(0, Math.floor(Number(input.elapsedMs)))
          : null,
      intervalBefore: row.intervalDays,
      intervalAfter: next.state.intervalDays,
      easeAfter: ease,
      reward: 0,
      reviewedAt: now,
    })

    return {
      word: row.word,
      correct,
      nextDueAt: next.dueAt,
      intervalDays: next.state.intervalDays,
      ease: next.state.ease,
      repetitions: next.state.repetitions,
      lapses: next.state.lapses,
      dueRemaining: await dueCountOf(userId, tx, now),
    }
  })
}

/**
 * ⭐⭐ **一场复习结束后的饼干结算**（用户 2026-12-14 定：完成后一次性下发；后改为按正确率）。
 *
 * 规则（用户 2026-12-14 改）：
 *   **单场上限 100**，`earned = floor(100 × 答对数 / 本场答题数)`；
 *   按正确率打折，不按单词数量（避免无限加生词刷饼干）。
 *   「随便复习」（mode=extra）整场 `was_due=false` → 0；同一场重复结算返回同一金额。
 *
 * ⚠️ **幂等**：账本 `(reason='vocab_review_session', refType='vocab_session', refId=sessionId)`
 *    一场只发一次；重复调结算返回上一次的金额（端侧超时重试仍看到同一个数）。
 * ⚠️ 先锁 `users` 行：同用户并发结算串行，避免同一场重复写账本。
 *    账本唯一索引 + 先查重再写，`grantVocabSessionCookies` 只负责写。
 * ⚠️ 不再按自然日/词数设上限；只按本场正确率。只结算**本场**的流水（sessionId）。
 *
 * @returns null = sessionId 非法 / 用户不存在；正常（含没答过题）回零值
 */
export async function settleVocabReviewSession(
  userId: number,
  rawSessionId: string,
  now: Date = new Date(),
): Promise<VocabSessionSettleResult | null> {
  const sessionId = String(rawSessionId ?? '').trim().slice(0, 64)
  if (!sessionId) return null

  return db.transaction(async (tx) => {
    /** ⭐ 先锁用户行：同用户并发结算串行（幂等仍由账本唯一键兜底） */
    const [locked] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
      .limit(1)
    if (!locked) return null

    const rows = await tx
      .select()
      .from(vocabReviews)
      .where(and(eq(vocabReviews.userId, userId), eq(vocabReviews.sessionId, sessionId)))
      .for('update')

    const totalWords = rows.length
    const correctWords = rows.filter((r) => r.correct).length
    /** 只有到期小考（due）发饼干 / 记小考完成；extra 全部 was_due=false → 0、不记 */
    const isDueExam = rows.some((r) => r.wasDue)
    const plan = isDueExam
      ? planVocabReward({ correctWords, totalWords })
      : { earned: 0 }

    /**
     * ⭐ 小考完成记录（用户 2026-12-14）：完成后 `下次小考 = now + 24h`，
     *    数字 = 本场 `wordCount`。同一场重试结算不能再次重置倒计时（sessionId 唯一）。
     * ⚠️ 在结算事务里写，结算失败 / 重试失败不会提前启动倒计时。
     */
    if (isDueExam) {
      const [done] = await tx
        .select({ id: vocabExams.id })
        .from(vocabExams)
        .where(and(eq(vocabExams.userId, userId), eq(vocabExams.sessionId, sessionId)))
        .limit(1)
      if (!done) {
        await tx.insert(vocabExams).values({
          userId,
          sessionId,
          wordCount: totalWords,
          completedAt: now,
          nextExamAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        })
      }
    }

    /**
     * ⭐ 当天累计封顶 100（用户 2026-12-14）：小考周期已经按 +24h 锁住；
     *    这里再用当天账本里已经发过的会话奖励兜底，确保任何边角都不突破。
     *    ⚠️ 重复结算时今天的账本里已经包含这一场 → plan 变 0，但 grant 会回放上一次的金额。
     */
    const earnedToday = await todayEarned(userId, tx, now)
    const amount = capVocabRewardByDaily(plan.earned, earnedToday)

    /** 重复结算时这里返回上一次的金额；金额为 0 时不写账本 */
    const earned = await grantVocabSessionCookies(tx, { userId, sessionId, amount })

    return {
      earned,
      correctWords,
      totalWords,
      maxReward: VOCAB_REVIEW_REWARD_MAX,
    }
  })
}

