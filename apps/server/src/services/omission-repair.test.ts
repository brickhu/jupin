import { describe, expect, it, vi } from 'vitest'
import type { WordScore } from '../engines/types'
import { omissionCandidates, repairMetrics, repairOmissions } from './omission-repair'

const w = (
  word: string,
  score: number,
  over: Partial<WordScore> = {},
): WordScore => ({
  word,
  score,
  dp: 'normal',
  startMs: 0,
  endMs: 40,
  sylls: [{ text: word, score, accent: 0, err: 0 }],
  ...over,
})

describe('omission 修复候选', () => {
  const words = [
    w('leave', 90, { endMs: 100 }),
    // 第一个 to：真正的 0 时长 omission（讯飞误判的那个）
    w('to', 0, { dp: 'omission', startMs: 580, endMs: 580 }),
    w('god', 90),
    // 第二个 to：正常读到
    w('to', 100, { startMs: 150, endMs: 220 }),
    // 非零时长的 omission 不是本轮对象
    w('and', 0, { dp: 'omission', startMs: 250, endMs: 300 }),
  ]

  it('只挑 0 时长 omission；同形词按出现次序编号', () => {
    expect(omissionCandidates(words)).toEqual([{ index: 1, word: 'to', ordinal: 1 }])
  })

  it('修复后：该词及其音节不进词均 / 音节均分母，完整度按比例加回', () => {
    const result = repairMetrics(
      [
        w('leave', 90, { sylls: [{ text: 'leave', score: 90, accent: 0, err: 0 }] }),
        w('to', 0, { dp: 'omission', startMs: 580, endMs: 580, sylls: [{ text: 'to', score: 0, accent: 0, err: 1 }] }),
        w('god', 90, { sylls: [{ text: 'god', score: 80, accent: 0, err: 0 }] }),
        w('now', 90, { sylls: [{ text: 'now', score: 70, accent: 0, err: 0 }] }),
      ],
      [{ index: 1, word: 'to', ordinal: 1 }],
      88,
      4,
    )
    expect(result.integrity).toBe(100)
    expect(result.wordMean).toBe(90)
    // 音节：90 + 80 + 70（不含被修复 to 的 0）；分母 3
    expect(result.syllableMean).toBe(80)
  })
})

describe('repairOmissions —— System One choice', () => {
  const words = [w('leave', 90), w('to', 0, { dp: 'omission', startMs: 580, endMs: 580 }), w('god', 90)]
  const pcm = new Uint8Array(32000)

  it('只发整句音频 + 原文 + 第几个词，问“读了 / 漏读”', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      const prompt = body.state.map((x: { text?: string }) => x.text ?? '').join(' ')
      expect(prompt).toContain('第 1 个 “to”')
      expect(prompt).toContain('弱读、连读')
      expect(body.questions.word_present.type).toBe('choice')
      expect(Object.keys(body.questions.word_present.criteria)).toEqual(['读了', '漏读'])
      expect(body.state.some((x: { type: string }) => x.type === 'audio')).toBe(true)
      return new Response(JSON.stringify({ answers: { word_present: { choice: '读了' } } }), { status: 200 })
    })
    const r = await repairOmissions({
      words, refText: 'leave to god', pcm, rawIntegrity: 96.3, referenceWordCount: 3,
      deps: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/systemone' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(r?.fixed).toEqual([{ index: 1, word: 'to', ordinal: 1 }])
    expect(r?.integrity).toBe(100)
    expect(r?.wordMean).toBe(90)
  })

  it('System One 判“漏读” ⇒ 不修改原判（return null）', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ answers: { word_present: { choice: '漏读' } } }), { status: 200 }),
    )
    const r = await repairOmissions({
      words, refText: 'leave to god', pcm, rawIntegrity: 96.3, referenceWordCount: 3,
      deps: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/systemone' },
    })
    expect(r).toBeNull()
  })

  it('原始完整度不在 90–99 区间不调用（<90 门槛拒收，>99 不需要复核）', async () => {
    const fetchImpl = vi.fn()
    for (const rawIntegrity of [84.9, 99.1]) {
      await repairOmissions({
        words, refText: 'leave to god', pcm, rawIntegrity, referenceWordCount: 3,
        deps: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/systemone' },
      })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
