import { randomUUID } from 'node:crypto'

import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm'
import {
  POINTS_PER_CORRECT_WORD,
  VOCAB_REVIEW_LIMIT,
  cleanVocabWord,
  easeFromStored,
  easeToStored,
  pickVocabOptions,
  srsNext,
  srsQualityOf,
  vocabReviewPointsOf,
  type DictEntryView,
  type VocabCandidate,
  type VocabItem,
  type VocabReviewCard,
  type VocabReviewResult,
  type VocabSessionSettleResult,
  type VocabSummaryResponse,
} from '@jushuo/shared'

import { db, type Executor } from '../db'
import {
  articles,
  dictEntries,
  users,
  vocabReviewSessionCards,
  vocabReviewSessions,
  vocabReviews,
  vocabWords,
} from '../db/schema'
import { lookupDictEntry } from './dict'
import { dictAudioRefsOfKeys } from './dict-audio'
import { POINT_REASON, grantPoints, readPoints } from './points'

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
 * · **复习没有小考时长限制**（用户 2026-12-29 定）：新词 / 取消掌握时 `dueAt = now`；
 *   一次复习取**已到期**（`dueAt <= now`）的未掌握词里 `dueAt` 最早的前 20 个
 *   —— SM-2 记忆曲线照常生效；不再有 24h 小考冷却 / 倒计时。
 * · **选项在服务端生成**（不在端上各挑各的）：同一张卡在两种设备上题面一致，
 *   干扰项也从同一份池子里来。
 * · **积分整场结束后一次性下发**（用户 2026-12-23 定，prd §7.6a / §7.12）：
 *   答题只记流水，结算时按 sessionId 把这一场捞出来，每个答对的词 2 分统一入账
 *   （`settleVocabReviewSession`）。复习**不再发饼干**。
 * · **重试幂等**：`attemptId` 是同一张卡的重试键；重试不重复推进曲线。
 * · **场次由服务端签发**：取卡时创建 `vocab_review_sessions` 与当场的卡片清单；
 *   答题必须命中该用户场次里的卡且词仍在到期状态，结算只统计当场实际发出的卡，
 *   账本按 `sessionId` 一场只发一次。客户端自造 / 预发多场都不能重复换积分。
 *
 * ⚠️ 写入所有权：本文件只写 `vocab_words` / `vocab_reviews` / 复习场次与卡片表；
 *    `point_ledger` 一律交给 `services/points.ts` 的 `grantPoints`，domain-write-guard 在钉这条；
 *    这里也不碰 `cookie_ledger` / `users.cookies`（复习不发饼干）。
 */

/** 正文词表池的缓存时间（新句入库后最多 5 分钟进池） */
const ARTICLE_POOL_TTL_MS = 5 * 60_000

/** 一场复习的有效期（从服务端发卡算起）；过期后不能再提交新答案，已有答题仍可结算 */
export const VOCAB_REVIEW_SESSION_TTL_MS = 24 * 60 * 60 * 1000

export class VocabInvalidWordError extends Error {}
export class VocabUnknownWordError extends Error {}
export type VocabReviewErrorCode =
  | 'REVIEW_SESSION_INVALID'
  | 'REVIEW_WORD_NOT_DUE'
  | 'REVIEW_ALREADY_ANSWERED'
  | 'REVIEW_ATTEMPT_CONFLICT'

export class VocabReviewSessionError extends Error {
  constructor(
    readonly code: VocabReviewErrorCode,
    message: string,
  ) {
    super(message)
  }
}

type VocabularyRow = typeof vocabWords.$inferSelect
type DictRow = typeof dictEntries.$inferSelect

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
      /** ⭐ 新词立即可复习（没有小考周期 / 冷却限制）；SM-2 照常从这一次开始算 */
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
 * ⚠️ 取消掌握后立即可复习（`dueAt = now`），不再等下一次小考周期。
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
  const dueAt = mastered ? undefined : now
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
async function optionPool(userId: number, database: Executor = db): Promise<VocabCandidate[]> {
  const own = await database
    .select({ word: vocabWords.word, senses: dictEntries.senses })
    .from(vocabWords)
    .leftJoin(dictEntries, eq(vocabWords.word, dictEntries.word))
    .where(eq(vocabWords.userId, userId))
  const cached = await database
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
  /** 服务端签发的场次 id —— 客户端提交答案 / 结算都必须原样带回 */
  sessionId: string
  cards: VocabReviewCard[]
}

/**
 * 取一次复习会话（prd §7.12，用户 2026-12-29 定：**没有小考周期 / 24h 冷却**，但保留 SM-2 到期筛选）。
 *
 * 取所有**已到期（`dueAt <= now`）且未掌握**的生词里 `dueAt` 最早的前 20 个；答对的词按 2 积分计
 * （整场结束统一结算，prd §7.12）。未到期的词不出现 —— 记忆曲线决定何时能复习，但没有 24h 小考冷却。
 *
 * ⚠️ 词条缺失（词典缓存被清过）的词**跳过不考**：没有释义的卡没法答，
 *    但它仍然留在生词本里，等下次查词补回词条。
 */
export async function reviewSession(userId: number, now: Date = new Date()): Promise<VocabSession> {
  return db.transaction(async (tx) => {
    const rows = await tx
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
      .limit(VOCAB_REVIEW_LIMIT)
      .for('update')

    const entries = await entriesOf(rows.map((r) => r.word), tx)
    const pool = await optionPool(userId, tx)
    const sessionId = randomUUID()
    const cards: VocabReviewCard[] = []
    const issued: Array<{ sessionId: string; vocabId: number; word: string; position: number }> = []
    for (const row of rows) {
      const entry = entryOf(entries.get(row.word))
      if (!entry) continue
      const position = cards.length + 1
      cards.push(cardOf(row, entry, pool))
      issued.push({ sessionId, vocabId: row.id, word: row.word, position })
    }

    await tx.insert(vocabReviewSessions).values({
      id: sessionId,
      userId,
      expiresAt: new Date(now.getTime() + VOCAB_REVIEW_SESSION_TTL_MS),
      createdAt: now,
    })
    if (issued.length > 0) await tx.insert(vocabReviewSessionCards).values(issued)

    return { sessionId, cards }
  })
}

/* ------------------------------------------------------------------ */
/* 复习：提交一次答案                                                  */
/* ------------------------------------------------------------------ */

/**
 * ⭐ 提交一次答题 —— **正确答案以服务端为准**（积分在整场结算时按答对词数发）。
 *
 * 端侧只传 `chosen`（选了哪个词）、`elapsedMs`（用时）与 `attemptId`（幂等键）；
 * 对错由这里比，所以改前端也刷不出积分。
 *
 * ⚠️ **重试幂等只认 `attemptId`**（而不是"几秒内算重试"）：
 *    时间窗口会把用户 5 秒内的第二次**正常**复习也当成重试（滑到过：
 *    标记已掌握又取消、然后立刻复习，返回的是上一次的结果）。
 *    同一个 attemptId 只落一行；重试直接回放那一行。
 * ⚠️ `sessionId` 必须是服务端取卡响应给出的场次：只用本人、未结算、未过期的场次，
 *    词必须在该场卡片清单里且当前仍到期；一张卡首次合法作答后不可用别的 attemptId 再答。
 *
 * @returns null = 这个词不在生词本里（调用方回 404）
 */
export interface ReviewVocabInput {
  chosen: string
  /** 答题用时（毫秒）；只影响质量分 */
  elapsedMs?: number
  /** 端侧幂等键：同一张卡的所有重试复用同一个值 */
  attemptId?: string
  /** 服务端在取卡时签发的场次 id */
  sessionId: string
}

async function reviewResultOf(
  row: VocabularyRow,
  correct: boolean,
  userId: number,
  tx: Executor,
  now: Date,
): Promise<VocabReviewResult> {
  return {
    word: row.word,
    correct,
    nextDueAt: row.dueAt.getTime(),
    intervalDays: row.intervalDays,
    ease: easeFromStored(row.ease),
    repetitions: row.repetitions,
    lapses: row.lapses,
    dueRemaining: await dueCountOf(userId, tx, now),
  }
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
  const sessionId = String(input.sessionId ?? '').trim().slice(0, 64)
  if (!sessionId) {
    throw new VocabReviewSessionError('REVIEW_SESSION_INVALID', '复习场次已失效，请返回重新开始复习')
  }

  return db.transaction(async (tx) => {
    /** ⚠️ 幂等键：同一张卡的重试只落一行（见函数头）。 */
    const requestedAttempt = String(input.attemptId ?? '').trim().slice(0, 64)
    const attemptId = requestedAttempt || randomUUID()

    async function replayOf(
      prior: typeof vocabReviews.$inferSelect,
    ): Promise<VocabReviewResult | null> {
      if (prior.word !== word || prior.sessionId !== sessionId) {
        throw new VocabReviewSessionError(
          'REVIEW_ATTEMPT_CONFLICT',
          '答题重试标识已被其他复习使用，请返回重新开始复习',
        )
      }
      const [current] = await tx
        .select()
        .from(vocabWords)
        .where(eq(vocabWords.id, prior.vocabId))
        .limit(1)
      if (!current) return null
      return reviewResultOf(current, Boolean(prior.correct), userId, tx, now)
    }

    /** 先回放已经成功的 retry：即使场次刚过期也不该把同一请求变成另一个错误。 */
    if (requestedAttempt) {
      const [prior] = await tx
        .select()
        .from(vocabReviews)
        .where(and(eq(vocabReviews.userId, userId), eq(vocabReviews.attemptId, requestedAttempt)))
        .limit(1)
      if (prior) return replayOf(prior)
    }

    /**
     * 场次必须属于本人、未结算、未过期；锁住它以便和“结算”串行。
     */
    const [session] = await tx
      .select({
        id: vocabReviewSessions.id,
        expiresAt: vocabReviewSessions.expiresAt,
        settledAt: vocabReviewSessions.settledAt,
      })
      .from(vocabReviewSessions)
      .where(and(eq(vocabReviewSessions.id, sessionId), eq(vocabReviewSessions.userId, userId)))
      .for('update')
      .limit(1)
    if (!session) {
      throw new VocabReviewSessionError('REVIEW_SESSION_INVALID', '复习场次无效，请返回重新开始复习')
    }
    if (session.settledAt !== null) {
      throw new VocabReviewSessionError('REVIEW_SESSION_INVALID', '这场复习已经结算，请返回重新开始复习')
    }
    if (session.expiresAt.getTime() <= now.getTime()) {
      throw new VocabReviewSessionError('REVIEW_SESSION_INVALID', '复习场次已过期，请返回重新开始复习')
    }

    /**
     * 先锁生词行、再锁场次卡片（与删除生词的级联顺序一致），避免和移出生词互相死锁。
     */
    const [row] = await tx
      .select()
      .from(vocabWords)
      .where(and(eq(vocabWords.userId, userId), eq(vocabWords.word, word)))
      .for('update')
      .limit(1)
    if (!row) return null

    const [card] = await tx
      .select({
        vocabId: vocabReviewSessionCards.vocabId,
        answeredAt: vocabReviewSessionCards.answeredAt,
      })
      .from(vocabReviewSessionCards)
      .where(
        and(
          eq(vocabReviewSessionCards.sessionId, sessionId),
          eq(vocabReviewSessionCards.word, word),
        ),
      )
      .for('update')
      .limit(1)
    if (!card || card.vocabId !== row.id) {
      throw new VocabReviewSessionError('REVIEW_SESSION_INVALID', '这个词不在这场复习里，请返回重新开始')
    }

    /**
     * 在卡片锁内再查一次幂等记录：并发提交同一个 attemptId 时，后到的请求
     * 等前一个事务提交后应回放同一条，而不是把卡片判成“已经答过”。
     */
    if (requestedAttempt) {
      const [prior] = await tx
        .select()
        .from(vocabReviews)
        .where(and(eq(vocabReviews.userId, userId), eq(vocabReviews.attemptId, requestedAttempt)))
        .for('update')
        .limit(1)
      if (prior) return replayOf(prior)
    }

    if (card.answeredAt !== null) {
      throw new VocabReviewSessionError('REVIEW_ALREADY_ANSWERED', '这张卡已经答过了，请继续下一张')
    }
    /**
     * ⭐ 防预发多场的关键：答题时要求词**现在仍到期**（不能只看到发卡时）。
     *    第一场答完后 `dueAt` 被推到未来，预先拿到的其它场次再来答会被这里挡住。
     */
    if (row.mastered || row.dueAt.getTime() > now.getTime()) {
      throw new VocabReviewSessionError('REVIEW_WORD_NOT_DUE', '这个词现在不在复习时间内')
    }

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
     * ⚠️ 这里**不发积分**：要等**整场复习结束**点「完成复习」才统一结算
     *    （整场一次性下发）。`wasDue` 只作为流水里的历史信息，不再驱动小考周期。
     */
    const wasDue = !row.mastered && row.dueAt.getTime() <= now.getTime()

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
      sessionId,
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

    await tx
      .update(vocabReviewSessionCards)
      .set({ answeredAt: now, correct })
      .where(
        and(
          eq(vocabReviewSessionCards.sessionId, sessionId),
          eq(vocabReviewSessionCards.vocabId, row.id),
        ),
      )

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
 * ⭐⭐ **一场复习结束后的积分结算**（用户 2026-12-23 定，prd §7.6a / §7.12）。
 *
 * 规则：每个**答对**的词 **2 积分**、答错 0；按词数算，**不按正确率、不设上限**；
 *   整场复习结束后点「完成复习」才一次性结算。任何一次复习都按同一规则计分。
 *   **不发饼干**：任何复习模式都不再写 cookie_ledger。
 *
 * ⚠️ **幂等**：`point_ledger` 的唯一键 `(reason='vocab_review', refType='vocab_session', refId=sessionId)`
 *    一场只记一次；重复调结算返回上一次记的积分（端侧超时重试仍看到同一个数）。
 * ⚠️ 先锁 `users` 行：同用户并发结算串行，避免同一场重复查重/写账本。
 * ⚠️ 只累计本场 `vocab_session_cards` 里已作答的卡片，不直接聚合任意复习流水。
 *    结算后场次置 `settled_at`，不能再向该场提交新答案。
 * ⚠️ 不再写 `vocab_exams` / 不重置任何复习周期（2026-12-29 起复习无时长限制）。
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

    /**
     * 场次必须属于本人；只统计**这一场实际发出的卡片**，不拿任意
     * `vocabReviews.sessionId` 聚合 —— 否则伪造 sessionId 的流水也能换积分。
     */
    const [session] = await tx
      .select({ id: vocabReviewSessions.id, settledAt: vocabReviewSessions.settledAt })
      .from(vocabReviewSessions)
      .where(and(eq(vocabReviewSessions.id, sessionId), eq(vocabReviewSessions.userId, userId)))
      .for('update')
      .limit(1)
    if (!session) return null

    const cards = await tx
      .select({
        answeredAt: vocabReviewSessionCards.answeredAt,
        correct: vocabReviewSessionCards.correct,
      })
      .from(vocabReviewSessionCards)
      .where(eq(vocabReviewSessionCards.sessionId, sessionId))
      .for('update')
    const answered = cards.filter((c) => c.answeredAt !== null)
    const totalWords = answered.length
    const correctWords = answered.filter((c) => c.correct === true).length

    /**
     * ⭐ 积分：每个答对的词 2 分（不设上限）。重复结算时 `grantPoints` 回放上一次记的金额；
     *    0 分（全错 / 没题）时不写账本。
     */
    const points = vocabReviewPointsOf({ correctWords })
    const granted = await grantPoints(tx, {
      userId,
      delta: points,
      reason: POINT_REASON.vocab,
      refType: 'vocab_session',
      refId: sessionId,
    })

    /** 结算后不再接受新答案；重复结算仍可回放同一批已答卡片的积分结果。 */
    if (session.settledAt === null) {
      await tx
        .update(vocabReviewSessions)
        .set({ settledAt: now })
        .where(eq(vocabReviewSessions.id, sessionId))
    }

    return {
      pointsEarned: granted.delta,
      pointsTotal: await readPoints(userId, tx),
      correctWords,
      totalWords,
      pointsPerCorrectWord: POINTS_PER_CORRECT_WORD,
    }
  })
}
