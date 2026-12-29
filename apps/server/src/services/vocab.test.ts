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
})
