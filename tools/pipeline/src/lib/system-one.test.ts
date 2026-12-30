import { describe, expect, it, vi } from 'vitest'

import { evaluateArticleMeta } from './system-one'
import type { DifficultyFeatures } from './difficulty-guard'

function features(overrides: Partial<DifficultyFeatures> = {}): DifficultyFeatures {
  return {
    vocabularyLevel: 1,
    syntaxLevel: 1,
    pronunciationLevel: 1,
    baseLevel: 1,
    minLevel: 1,
    maxLevel: 2,
    minLabel: 'A2',
    maxLabel: 'B1',
    baseLabel: 'A2',
    vocabularyLabel: 'A2',
    syntaxLabel: 'A2',
    pronunciationLabel: 'A2',
    words: 5,
    contentWords: 3,
    sentences: 1,
    avgSentenceWords: 5,
    subordinators: [],
    punctuation: { commas: 0, semicolons: 0, colons: 0, dashes: 0 },
    notableWords: [],
    hardWords: [],
    avgSyllables: 1.2,
    maxSyllables: 2,
    pronunciationHardShare: 0,
    sibilantDensity: 0,
    ...overrides,
  }
}

function allTagScores(value: number, overrides: Record<string, number> = {}): Record<string, { score: number }> {
  const answers: Record<string, { score: number }> = {}
  for (let i = 0; i < 12; i++) answers['tag_' + i] = { score: value }
  for (const [k, v] of Object.entries(overrides)) answers[k] = { score: v }
  return answers
}

function okResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as Response
}

describe('System One 内容元数据判定', () => {
  it('一次请求里做难度区间 choice + 12 个标签 score；标签多选按贴合度降序截到 3 个', async () => {
    const fetchImpl = vi.fn(async () =>
      okResponse({
        answers: {
          difficulty: { choice: 'B1' },
          ...allTagScores(0.2, { tag_0: 2.8, tag_1: 2.2, tag_2: 2.95, tag_3: 2.1 }),
        },
      }),
    )
    const out = await evaluateArticleMeta('The only thing we have to fear is fear itself.', features(), {
      apiKey: 'test-key',
      model: 'test-model',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(out.difficulty).toBe('B1')
    expect(out.tags).toEqual(['成长', '燃', '通透'])
    expect(out.tagScores['爱']).toBe(0.2)

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ark.cn-beijing.volces.com/api/v1/systemone')
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-key')
    expect(headers['ark-beta-systemone-api']).toBe('true')
    const body = JSON.parse(String(init.body)) as {
      model: string
      state: Array<{ text: string }>
      questions: Record<string, { type: string; criteria?: Record<string, string> }>
    }
    expect(body.model).toBe('test-model')
    expect(body.state[0]!.text).toContain('The only thing we have to fear')
    expect(body.state[0]!.text).toContain('允许区间')
    expect(Object.keys(body.questions)).toHaveLength(13)
    expect(body.questions.difficulty!.type).toBe('choice')
    // 只允许硬区间内的 A2 / B1，System One 不会看到区间外的选项
    expect(Object.keys(body.questions.difficulty!.criteria!)).toEqual(['A2', 'B1'])
    expect(body.questions['tag_0']!.type).toBe('score')
    expect((body.questions['tag_0'] as unknown as { criteria: string[] }).criteria).toHaveLength(4)
    expect(Object.keys(body.questions)).toContain('tag_11')
  })

  it('硬区间只有一档时不问 difficulty，直接采用该档；没有标签达到阈值就返回空数组', async () => {
    const fetchImpl = vi.fn(async () =>
      okResponse({ answers: allTagScores(0.2) }),
    )
    const out = await evaluateArticleMeta('Short and sweet.', features({ minLevel: 1, maxLevel: 1, minLabel: 'A2', maxLabel: 'A2' }), {
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(out.difficulty).toBe('A2')
    expect(out.tags).toEqual([])
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as {
      questions: Record<string, unknown>
    }
    expect(body.questions.difficulty).toBeUndefined()
    expect(Object.keys(body.questions)).toHaveLength(12)
  })

  it('难度越出允许区间 / 标签概率缺失 / HTTP 失败都直接报错', async () => {
    const badDifficulty = vi.fn(async () =>
      okResponse({ answers: { difficulty: { choice: 'C2' }, ...allTagScores(0.2) } }),
    )
    await expect(
      evaluateArticleMeta('Short.', features(), {
        apiKey: 'k',
        fetchImpl: badDifficulty as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/不在允许区间/)

    const missingTag = vi.fn(async () =>
      okResponse({ answers: { difficulty: { choice: 'B1' } } }),
    )
    await expect(
      evaluateArticleMeta('Short.', features(), {
        apiKey: 'k',
        fetchImpl: missingTag as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/标签结果不完整/)

    const httpError = vi.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => 'upstream down',
    }) as Response)
    await expect(
      evaluateArticleMeta('Short.', features(), {
        apiKey: 'k',
        fetchImpl: httpError as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/System One HTTP 503/)
  })

  it('缺少 ARK_API_KEY 时清晰报错', async () => {
    await expect(
      evaluateArticleMeta('Short.', features(), { apiKey: '' }),
    ).rejects.toThrow(/缺少 ARK_API_KEY/)
  })
})
