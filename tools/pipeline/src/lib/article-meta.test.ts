import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_ARTICLE_WORDS, plainWordsOf } from '@jushuo/shared'

const mocks = vi.hoisted(() => ({
  chatJson: vi.fn(),
  chatJsonWithTools: vi.fn(),
}))

const guard = vi.hoisted(() => ({
  analyzeDifficulty: vi.fn(),
  difficultyFactsText: vi.fn(),
  difficultyInRange: vi.fn(),
  parseDifficultyBasis: vi.fn(),
}))

vi.mock('./llm', () => ({
  chatJson: mocks.chatJson,
  chatJsonWithTools: mocks.chatJsonWithTools,
}))
vi.mock('./difficulty-guard', () => guard)

import { gradeArticles, isOverWordLimit, isVerbatimExcerpt } from './article-meta'

const EXCERPT = 'Problems that seem impossible at one level are often quite accessible from a different one.'
const LONG_INPUT = EXCERPT + ' ' + 'This extra explanation goes on and on. '.repeat(8)

function graded(index: number, text: string) {
  return {
    index,
    text,
    translation: '译文',
    difficulty: 'B1',
    difficultyBasis: { words: [], syntax: '' },
    tags: ['成长'],
    reject: false,
    reason: '',
    instruction: '',
    words: [],
    emphasis: [],
  }
}

describe('50 词硬上限与超限压缩', () => {
  beforeEach(() => {
    mocks.chatJson.mockReset()
    mocks.chatJsonWithTools.mockReset()
    guard.analyzeDifficulty.mockReset()
    guard.difficultyFactsText.mockReset()
    guard.difficultyInRange.mockReset()
    guard.parseDifficultyBasis.mockReset()
    guard.analyzeDifficulty.mockReturnValue({ minLevel: 0, maxLevel: 5, minLabel: 'A1', maxLabel: 'C2' })
    guard.difficultyFactsText.mockReturnValue('硬特征：测试')
    guard.difficultyInRange.mockReturnValue(true)
    guard.parseDifficultyBasis.mockReturnValue({ ok: true, basis: { words: [], syntax: '' } })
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
    expect(gradeCall[1]!.content).toContain('硬特征：测试')
    expect(gradeCall[0]!.content).toContain('difficultyBasis')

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

  it('难度标签越界会复核；复核仍不合规直接报错', async () => {
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, 'Short and sweet.')] })
    guard.difficultyInRange.mockReturnValueOnce(false).mockReturnValueOnce(true)
    mocks.chatJson.mockResolvedValue({
      difficulty: 'B1',
      difficultyBasis: { words: [], syntax: '' },
    })
    const out = await gradeArticles('Short and sweet.')
    expect(mocks.chatJson).toHaveBeenCalledTimes(1)
    expect(out[0]!.difficulty).toBe('B1')

    guard.difficultyInRange.mockReturnValue(false)
    mocks.chatJson.mockResolvedValue({
      difficulty: 'C2',
      difficultyBasis: { words: [], syntax: '' },
    })
    await expect(gradeArticles('Short and sweet.')).rejects.toThrow(/难度判定不合规/)
  })

  it('难度证据引用了不存在的词也会触发复核', async () => {
    mocks.chatJsonWithTools.mockResolvedValue({ articles: [graded(1, 'Short and sweet.')] })
    guard.parseDifficultyBasis.mockReturnValueOnce({
      ok: false,
      basis: { words: [], syntax: '' },
      problem: '引用了正文里不存在的词：assumption',
    })
    mocks.chatJson.mockResolvedValue({
      difficulty: 'B1',
      difficultyBasis: { words: [], syntax: '' },
    })
    const out = await gradeArticles('Short and sweet.')
    expect(mocks.chatJson).toHaveBeenCalledTimes(1)
    expect(out[0]!.difficulty).toBe('B1')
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
