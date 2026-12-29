import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_ARTICLE_WORDS, plainWordsOf } from '@jushuo/shared'

const mocks = vi.hoisted(() => ({
  chatJson: vi.fn(),
  chatJsonWithTools: vi.fn(),
}))

vi.mock('./llm', () => ({
  chatJson: mocks.chatJson,
  chatJsonWithTools: mocks.chatJsonWithTools,
}))

import { gradeArticles, isOverWordLimit, isVerbatimExcerpt } from './article-meta'

const EXCERPT = 'Problems that seem impossible at one level are often quite accessible from a different one.'
const LONG_INPUT = EXCERPT + ' ' + 'This extra explanation goes on and on. '.repeat(8)

function graded(index: number, text: string) {
  return {
    index,
    text,
    translation: '译文',
    difficulty: 'B1',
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
