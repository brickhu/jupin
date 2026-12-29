import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')

const VOCAB = read('./vocab.ts')
const ROUTE = read('../routes/vocab.ts')

/** 生词复习：去掉小考周期 / 24h 冷却，但保留 SM-2 到期筛选（prd §7.12，用户 2026-12-29 定） */
describe('生词复习 · 无时长限制（2026-12-29 定）', () => {
  it('取会话：已到期的未掌握词里 dueAt 最早的前 20 个（SM-2 到期筛选保留）', () => {
    expect(VOCAB).toContain('export async function reviewSession(userId: number, now: Date = new Date()): Promise<VocabSession>')
    const start = VOCAB.indexOf('export async function reviewSession')
    const end = VOCAB.indexOf('/* 复习：提交一次答案')
    const session = VOCAB.slice(start, end)
    expect(session).toContain('eq(vocabWords.mastered, false)')
    expect(session).toContain('lte(vocabWords.dueAt, now)')
    expect(session).toContain('orderBy(asc(vocabWords.dueAt))')
    expect(session).toContain('.limit(VOCAB_REVIEW_LIMIT)')
    expect(session).not.toContain('mode')
    expect(session).not.toContain('RAND()')
    expect(session).toContain('const sessionId = randomUUID()')
    expect(session).toContain('insert(vocabReviewSessions)')
    expect(session).toContain('insert(vocabReviewSessionCards)')
    expect(session).toContain('return { sessionId, cards }')
  })

  it('结算只发积分（按答对词数 × 2），不再写小考完成记录', () => {
    expect(VOCAB).toContain('vocabReviewPointsOf({ correctWords })')
    expect(VOCAB).not.toContain('vocabExams')
    expect(VOCAB).not.toContain('nextExamAt')
  })

  it('路由不再有 due / extra 模式；返回类型不再带 exam', () => {
    expect(ROUTE).not.toContain("mode: z.enum(['due', 'extra'])")
    expect(ROUTE).not.toContain('mode=due')
    expect(ROUTE).toContain('const data = await reviewSession(c.get(\'userId\'))')
  })

  it('场次由服务端签发；答题必须带场次、卡片已发且词仍到期，不能用自造 sessionId 换分', () => {
    expect(VOCAB).toContain('export class VocabReviewSessionError extends Error')
    expect(VOCAB).toContain("if (requestedAttempt) {\n      const [prior]")
    expect(VOCAB).toContain('eq(vocabReviewSessions.id, sessionId), eq(vocabReviewSessions.userId, userId)')
    expect(VOCAB).toContain('eq(vocabReviewSessionCards.sessionId, sessionId)')
    expect(VOCAB).toContain('eq(vocabReviewSessionCards.word, word)')
    expect(VOCAB).toContain("if (card.answeredAt !== null)")
    expect(VOCAB).toContain("throw new VocabReviewSessionError('REVIEW_WORD_NOT_DUE'")
    expect(VOCAB).toContain('if (row.mastered || row.dueAt.getTime() > now.getTime())')
    expect(VOCAB).not.toContain('String(input.sessionId ?? \'\').trim().slice(0, 64) || null')
    expect(ROUTE).toContain('sessionId: z.string().min(1).max(64)')
    expect(ROUTE).not.toContain('sessionId: z.string().max(64).optional()')
  })

  it('结算只统计本场实际发出的卡片，不直接聚合任意 vocabReviews.sessionId；结算后封场', () => {
    const settle = VOCAB.slice(VOCAB.indexOf('export async function settleVocabReviewSession'))
    expect(settle).toContain('from(vocabReviewSessions)')
    expect(settle).toContain('from(vocabReviewSessionCards)')
    expect(settle).toContain('eq(vocabReviewSessionCards.sessionId, sessionId)')
    expect(settle).toContain('const answered = cards.filter((c) => c.answeredAt !== null)')
    expect(settle).toContain('settledAt')
    expect(settle).not.toContain('from(vocabReviews)')
  })
})
