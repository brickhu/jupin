import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { judgeReadingContentGate, systemOneGatePrompt, CONTENT_GATE_MISMATCH_DETAIL } from './content-gate'

/**
 * 内容门槛主判定 = 火山方舟 System One 的**单个 yes/no choice**。
 * 这组用例只打桩网络：请求形状、yes/no 结论、以及失败时自动降级到 Qwen ASR。
 */
const REF = 'Time flies.'

function okJson(payload: unknown) {
  return new Response(JSON.stringify(payload), { status: 200 })
}

function systemAnswer(choice: string, extra: Record<string, unknown> = {}) {
  return okJson({
    answers: { pass: { choice, probabilities: choice === 'yes' ? { yes: 0.98, no: 0.02 } : { yes: 0.01, no: 0.99 } } },
    usage: { input_tokens: 555, output_tokens: 0 },
    ...extra,
  })
}

function asrOk(transcript = REF) {
  return okJson({ output: { text: transcript }, usage: { input_tokens: 100, output_tokens: 12 } })
}

describe('systemOneGatePrompt —— 单 yes/no 的英文提示词', () => {
  it('⭐ 只让比较原句与录音，判定四条：没读错 / 没漏词 / 没多读 / 听得清；A=结巴重复不算多读', () => {
    const prompt = systemOneGatePrompt('In 2026, our sales grew by 10 percent.')
    expect(prompt).toContain('Reference sentence: In 2026, our sales grew by 10 percent.')
    expect(prompt).toContain('Does the speaker read the reference sentence completely and correctly?')
    expect(prompt).toContain('no words are misread or replaced')
    expect(prompt).toContain('no words are omitted')
    expect(prompt).toContain('no words or sentences that are not in the reference are added')
    expect(prompt).toContain('every word and the whole sentence are intelligible')
    expect(prompt).toContain('Stuttering that repeats the same word several times is NOT "added words"')
    expect(prompt).toContain('Normal accent, linking, weak forms, and speaking rate are fine.')
    /** 不写数字 / 年份 / 百分比特例（System One 直接听音频对比语义；加说明反而干扰） */
    expect(prompt).not.toContain('twenty twenty-six')
    expect(prompt).not.toContain('ten percent')
  })
})

describe('judgeReadingContentGate —— System One 主判定', () => {
  it('⭐ yes ⇒ match（只调 System One，不调降级 ASR）；请求是 16k WAV + 单个 choice yes/no', async () => {
    const systemFetch = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://example.test/systemone')
      const headers = init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer ark-test')
      expect(headers['ark-beta-systemone-api']).toBe('true')
      const body = JSON.parse(String(init?.body))
      expect(body.model).toBe('test-model')
      expect(body.state[0].type).toBe('text')
      expect(body.state[0].text).toBe(systemOneGatePrompt(REF))
      expect(body.state[1].type).toBe('audio')
      expect(String(body.state[1].audio_url).startsWith('data:audio/wav;base64,')).toBe(true)
      /** 只有一个问题、两个选项：yes / no（不拆多问题，也不让模型写原因） */
      expect(Object.keys(body.questions)).toEqual(['pass'])
      expect(body.questions.pass.type).toBe('choice')
      expect(Object.keys(body.questions.pass.criteria).sort()).toEqual(['no', 'yes'])
      return systemAnswer('yes')
    })
    const asrFetch = vi.fn(async () => asrOk())
    const v = await judgeReadingContentGate({
      refText: REF,
      pcm: new Uint8Array(32000),
      deps: {
        apiKey: 'ark-test',
        model: 'test-model',
        endpoint: 'https://example.test/systemone',
        fetchImpl: systemFetch as unknown as typeof fetch,
        asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
      },
    })
    expect(v).toMatchObject({ verdict: 'match', gate: 'systemone' })
    expect(v.detail).toBeUndefined()
    expect(systemFetch).toHaveBeenCalledTimes(1)
    expect(asrFetch).not.toHaveBeenCalled()
  })

  it('⭐ no ⇒ mismatch（通用文案，不列错词；不调降级 ASR，也不调讯飞）', async () => {
    const systemFetch = vi.fn(async () => systemAnswer('no'))
    const asrFetch = vi.fn(async () => asrOk())
    const v = await judgeReadingContentGate({
      refText: REF,
      pcm: new Uint8Array(32000),
      deps: {
        apiKey: 'ark-test',
        endpoint: 'https://example.test/systemone',
        fetchImpl: systemFetch as unknown as typeof fetch,
        asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
      },
    })
    expect(v).toMatchObject({ verdict: 'mismatch', gate: 'systemone', detail: CONTENT_GATE_MISMATCH_DETAIL })
    expect(CONTENT_GATE_MISMATCH_DETAIL).toContain('读错')
    expect(CONTENT_GATE_MISMATCH_DETAIL).toContain('漏词')
    expect(CONTENT_GATE_MISMATCH_DETAIL).toContain('多读')
    expect(CONTENT_GATE_MISMATCH_DETAIL).toContain('听不清')
    expect(asrFetch).not.toHaveBeenCalled()
  })

  it('⭐ 没有 ARK key ⇒ 直接降级 Qwen ASR，返回 gate=asr（不阻断）', async () => {
    const asrFetch = vi.fn(async (url: string) => {
      expect(url).toBe('https://example.test/asr')
      return asrOk(REF)
    })
    const v = await judgeReadingContentGate({
      refText: REF,
      pcm: new Uint8Array(32000),
      deps: {
        apiKey: '',
        asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
      },
    })
    expect(v).toMatchObject({ verdict: 'match', gate: 'asr' })
    expect(asrFetch).toHaveBeenCalledTimes(1)
  })

  it('⭐ System One HTTP 失败 / 抛错 / 没有合法 choice ⇒ 自动降级 Qwen ASR 并采用其结果', async () => {
    const failures: Array<() => Promise<Response>> = [
      async () => new Response('bad', { status: 500 }),
      async () => {
        throw new Error('systemone timeout')
      },
      async () => systemAnswer('maybe'),
    ]
    for (const systemImpl of failures) {
      const systemFetch = vi.fn(systemImpl)
      const asrFetch = vi.fn(async () => asrOk(REF))
      const v = await judgeReadingContentGate({
        refText: REF,
        pcm: new Uint8Array(32000),
        deps: {
          apiKey: 'ark-test',
          endpoint: 'https://example.test/systemone',
          fetchImpl: systemFetch as unknown as typeof fetch,
          asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
        },
      })
      expect(v).toMatchObject({ verdict: 'match', gate: 'asr' })
      expect(systemFetch).toHaveBeenCalledTimes(1)
      expect(asrFetch).toHaveBeenCalledTimes(1)
    }
  })

  it('⭐ System One 与降级 ASR 都没结论 ⇒ unknown（交调用方按网络失败处理）', async () => {
    const systemFetch = vi.fn(async () => new Response('bad', { status: 503 }))
    const asrFetch = vi.fn(async () => new Response('bad', { status: 500 }))
    const v = await judgeReadingContentGate({
      refText: REF,
      pcm: new Uint8Array(32000),
      deps: {
        apiKey: 'ark-test',
        endpoint: 'https://example.test/systemone',
        fetchImpl: systemFetch as unknown as typeof fetch,
        asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
      },
    })
    expect(v).toMatchObject({ verdict: 'unknown', gate: 'asr' })
  })

  it('⭐ 降级 ASR 判不通过时保留 ASR 的错词说明（gate=asr）', async () => {
    const systemFetch = vi.fn(async () => new Response('bad', { status: 500 }))
    const asrFetch = vi.fn(async () => asrOk('Time flies away'))
    const v = await judgeReadingContentGate({
      refText: REF,
      pcm: new Uint8Array(32000),
      deps: {
        apiKey: 'ark-test',
        endpoint: 'https://example.test/systemone',
        fetchImpl: systemFetch as unknown as typeof fetch,
        asrDeps: { apiKey: 'asr-key', endpoint: 'https://example.test/asr', fetchImpl: asrFetch as unknown as typeof fetch },
      },
    })
    expect(v.verdict).toBe('mismatch')
    expect(v.gate).toBe('asr')
    expect(v.detail).toContain('多读了')
  })
})

describe('scoring 接线守门', () => {
  it('computeSubmission 走 System One 主门槛（judgeReadingContentGate），msg 失败文案不再写死「语音识别」', () => {
    const src = readFileSync(new URL('./scoring.ts', import.meta.url), 'utf-8')
    expect(src).toContain("import { judgeReadingContentGate } from './content-gate'")
    expect(src).toContain('judgeReadingContentGate({ refText, pcm: normalized.pcm })')
    expect(src).not.toContain('judgeReadingContent({ refText')
    expect(src).toContain('朗读内容校验服务暂时不可用，请稍后重试')
  })
})
