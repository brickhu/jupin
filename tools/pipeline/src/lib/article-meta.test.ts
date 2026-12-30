import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_ARTICLE_WORDS, plainWordsOf } from '@jushuo/shared'

const mocks = vi.hoisted(() => ({
  chatJson: vi.fn(),
  chatJsonWithTools: vi.fn(),
  evaluateArticleMeta: vi.fn(),
}))

const guard = vi.hoisted(() => ({
  analyzeDifficulty: vi.fn(),
}))

vi.mock('./llm', () => ({
  chatJson: mocks.chatJson,
  chatJsonWithTools: mocks.chatJsonWithTools,
}))
vi.mock('./difficulty-guard', () => guard)
vi.mock('./system-one', () => ({ evaluateArticleMeta: mocks.evaluateArticleMeta }))

import { gradeArticles, isOverWordLimit, isVerbatimExcerpt } from './article-meta'

const EXCERPT = 'Problems that seem impossible at one level are often quite accessible from a different one.'
const LONG_INPUT = EXCERPT + ' ' + 'This extra explanation goes on and on. '.repeat(8)

function graded(index: number, text: string) {
  return {
    index,
    text,
    translation: '译文',
    emphasis: [],
  }
}

describe('50 词硬上限与超限压缩', () => {
  beforeEach(() => {
    mocks.chatJson.mockReset()
    mocks.chatJsonWithTools.mockReset()
    mocks.evaluateArticleMeta.mockReset()
    guard.analyzeDifficulty.mockReset()
    guard.analyzeDifficulty.mockReturnValue({ minLevel: 0, maxLevel: 5, minLabel: 'A1', maxLabel: 'C2' })
    mocks.evaluateArticleMeta.mockResolvedValue({
      difficulty: 'B1',
      tags: ['成长'],
      tagScores: {},
    })
  })

  it('≤50 词的英文只纠错，不调用压缩模型', async () => {
    const text = 'Short and sweet.'
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, text)] })
    const out = await gradeArticles(text)
    expect(mocks.chatJson).not.toHaveBeenCalled()
    expect(out[0]!.text).toBe(text)
    expect(out[0]!.condenseMode).toBeNull()
    expect(out[0]!.sourceText).toBeNull()
  })

  it('>50 词先走压缩；逐字摘录会标为 excerpt，并把压缩后的正文交给定级/翻译', async () => {
    mocks.chatJson.mockResolvedValue({ items: [{ index: 1, mode: 'excerpt', text: EXCERPT }] })
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, EXCERPT)] })

    const out = await gradeArticles(LONG_INPUT)
    expect(mocks.chatJson).toHaveBeenCalledTimes(1)
    const condenseCall = mocks.chatJson.mock.calls[0]![0] as Array<{ content: string }>
    expect(condenseCall[0]!.content).toContain('优先摘录')
    expect(condenseCall[0]!.content).toContain(String(MAX_ARTICLE_WORDS))
    const gradeCall = mocks.chatJsonWithTools.mock.calls[0]![0] as Array<{ content: string }>
    expect(gradeCall[1]!.content).toContain(EXCERPT)
    expect(gradeCall[1]!.content).not.toContain('This extra explanation')
    expect(gradeCall[0]!.content).not.toContain('难度证据')
    expect(gradeCall[0]!.content).not.toContain('句中释义')
    expect(gradeCall[0]!.content).not.toContain('标签词表')

    expect(out[0]!.text).toBe(EXCERPT)
    expect(plainWordsOf(out[0]!.text).length).toBeLessThanOrEqual(MAX_ARTICLE_WORDS)
    expect(out[0]!.condenseMode).toBe('excerpt')
  })

  it('模型声称摘录但不是原文连续子串时，不冒充摘录，降为 rewrite', async () => {
    const rewritten = 'A different line that is not copied from the source.'
    mocks.chatJson.mockResolvedValue({ items: [{ index: 1, mode: 'excerpt', text: rewritten }] })
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, rewritten)] })
    const out = await gradeArticles(LONG_INPUT)
    expect(out[0]!.text).toBe(rewritten)
    expect(out[0]!.condenseMode).toBe('rewrite')
  })

  it('压缩结果超限会重试一次；仍超限则报错，不让超限正文流出', async () => {
    mocks.chatJson
      .mockResolvedValueOnce({ items: [{ index: 1, mode: 'rewrite', text: 'word '.repeat(51).trim() }] })
      .mockResolvedValueOnce({ items: [{ index: 1, mode: 'excerpt', text: EXCERPT }] })
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, EXCERPT)] })
    const out = await gradeArticles(LONG_INPUT)
    expect(mocks.chatJson).toHaveBeenCalledTimes(2)
    expect(out[0]!.condenseMode).toBe('excerpt')

    mocks.chatJson.mockReset()
    mocks.chatJson.mockResolvedValue({ items: [{ index: 1, mode: 'rewrite', text: 'word '.repeat(51).trim() }] })
    await expect(gradeArticles(LONG_INPUT)).rejects.toThrow(/自动压缩失败/)
  })

  it('定级/翻译阶段若把正文写出 50 词，直接报错', async () => {
    const tooLong = 'word '.repeat(MAX_ARTICLE_WORDS + 1).trim()
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, tooLong)] })
    await expect(gradeArticles('Short input.')).rejects.toThrow(/50 词上限/)
  })

  it('难度与多选标签来自 System One；聊天模型不再产出逐词释义', async () => {
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, 'Short and sweet.')] })
    mocks.evaluateArticleMeta.mockResolvedValue({
      difficulty: 'B2',
      tags: ['通透', '成长'],
      tagScores: { 通透: 0.8, 成长: 0.6 },
    })
    const out = await gradeArticles('Short and sweet.')
    expect(mocks.evaluateArticleMeta).toHaveBeenCalledTimes(1)
    expect(mocks.evaluateArticleMeta.mock.calls[0]![0]).toBe('Short and sweet.')
    expect(out[0]!.difficulty).toBe('B2')
    expect(out[0]!.tags).toEqual(['通透', '成长'])
    expect(out[0]!.words.every((w) => w.meaning === '')).toBe(true)
    expect(out[0]!.rejected).toBe(false)
  })

  it('System One 判定没有共鸣标签时拒收', async () => {
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, 'Short and sweet.')] })
    mocks.evaluateArticleMeta.mockResolvedValue({ difficulty: 'B1', tags: [], tagScores: {} })
    const out = await gradeArticles('Short and sweet.')
    expect(out[0]!.rejected).toBe(true)
    expect(out[0]!.rejectReason).toBe('没有合适的共鸣标签')
    expect(out[0]!.tags).toEqual([])
  })

  it('System One 失败时直接报错，不静默回退', async () => {
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, 'Short and sweet.')] })
    mocks.evaluateArticleMeta.mockRejectedValue(new Error('System One HTTP 503'))
    await expect(gradeArticles('Short and sweet.')).rejects.toThrow(/System One HTTP 503/)
  })

  it('正文词内 dash 在定稿前规范成空格（LLM 拿到的是拆好的文本）', async () => {
    mocks.chatJsonWithTools.mockImplementation(async (messages: Array<{ content: string }>) => {
      expect(messages[1]!.content).toContain('gracefully and')
      expect(messages[1]!.content).not.toContain('gracefully—and')
      return { articles: [graded(1, 'gracefully and')] }
    })
    const out = await gradeArticles('gracefully—and')
    expect(out[0]!.text).toBe('gracefully and')
  })
})

describe('长度与摘录的纯函数', () => {
  it('词数上限按 plainWordsOf 计，标点不算词', () => {
    expect(isOverWordLimit('word '.repeat(MAX_ARTICLE_WORDS).trim() + '...')).toBe(false)
    expect(isOverWordLimit('word '.repeat(MAX_ARTICLE_WORDS + 1).trim())).toBe(true)
  })

  it('摘录校验只归一空白和弯直引号', () => {
    expect(isVerbatimExcerpt('A “quoted” line.\nNext line.', 'A "quoted" line.')).toBe(true)
    expect(isVerbatimExcerpt('A quoted line. Next line.', 'A quoted line.')).toBe(true)
    expect(isVerbatimExcerpt('A quoted line. Next line.', 'A quoted line...')).toBe(false)
    expect(isVerbatimExcerpt('A quoted line. Next line.', 'Next line. A quoted line.')).toBe(false)
  })
})
