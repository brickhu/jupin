import { describe, expect, it, vi } from 'vitest'

import { CONTENT_ASR_MODEL, judgeReadingContent, ReadingMismatchError } from './content-asr'

const args = {
  refText: 'Simplicity is the ultimate sophistication.',
  pcm: new Uint8Array(32000),
}

function ok(transcript: string) {
  return new Response(JSON.stringify({ output: { text: transcript }, usage: { input_tokens: 100, output_tokens: 12 } }), { status: 200 })
}

describe('judgeReadingContent —— Qwen ASR 内容门槛', () => {
  it('发整句 PCM WAV 给 qwen-audio-3.1-asr-flash；转写对得上 ⇒ match', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      expect(body.model).toBe(CONTENT_ASR_MODEL)
      expect(body.parameters).toEqual({ sample_rate: '16000', format: 'wav' })
      const data = body.input.messages[0].content[0].input_audio.data as string
      expect(data.startsWith('data:audio/wav;base64,')).toBe(true)
      return ok('Simplicity is the ultimate sophistication')
    })
    const v = await judgeReadingContent({
      ...args,
      deps: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(v.verdict).toBe('match')
    expect(v.wer).toBe(0)
  })

  it('对不上原文 ⇒ mismatch（如读别的句子 / 乱发音）', async () => {
    const v = await judgeReadingContent({
      ...args,
      deps: { fetchImpl: (async () => ok('completely unrelated words')) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
    })
    expect(v.verdict).toBe('mismatch')
    expect(v.wer).toBeGreaterThan(0.2)
    expect(v.detail).toContain('the 你发成了completely')
  })

  it('⭐⭐ 错词容错：20 词 3 个不同错词（WER=0.15）⇒ match 且不带错词弹窗；4 个（0.20）⇒ mismatch', async () => {
    const refText = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'
    const call = async (transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const within = await call('alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec wronga wrongb wrongc')
    expect(within.verdict).toBe('match')
    expect(within.wer).toBe(0.15)
    expect(within.detail).toBeUndefined()

    const over = await call('alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa wrongd wronga wrongb wrongc')
    expect(over.verdict).toBe('mismatch')
    expect(over.wer).toBe(0.2)
    expect(over.detail).toContain('quebec 你发成了wrongd')
  })

  it('⭐ 无下限（短句 0 容错）& 相同单词只算 1 个错词：5 词错 1 个 mismatch；7 词两处 the 错成 a 只算 1 个 ⇒ match', async () => {
    const call = async (refText: string, transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const oneWrong = await call('Simplicity is the ultimate sophistication', 'Simplicity is the ultimate wrong')
    expect(oneWrong.verdict).toBe('mismatch')
    expect(oneWrong.wer).toBe(0.2)
    expect(oneWrong.detail).toContain('sophistication 你发成了wrong')

    const twoSame = await call('the cat and the dog ran fast', 'a cat and a dog ran fast')
    expect(twoSame.verdict).toBe('match')
    expect(twoSame.wer).toBe(0.2857)
    expect(twoSame.detail).toBeUndefined()
  })

  it('⭐ 非英文内容直接 mismatch（英文部分全对也拒绝），detail 指明非英文片段', async () => {
    const v = await judgeReadingContent({
      ...args,
      deps: {
        fetchImpl: (async () => ok('Simplicity is the ultimate sophistication 你好')) as unknown as typeof fetch,
        apiKey: 'test',
        endpoint: 'https://example.test/asr',
      },
    })
    expect(v.verdict).toBe('mismatch')
    expect(v.detail).toContain('非英文')
    expect(v.detail).toContain('你好')
  })

  it('⭐ 英文数词与阿拉伯数字等价：原文 five 被识别成 5 ⇒ match', async () => {
    const v = await judgeReadingContent({
      refText: 'It costs five dollars',
      pcm: new Uint8Array(32000),
      deps: {
        fetchImpl: (async () => ok('It costs 5 dollars')) as unknown as typeof fetch,
        apiKey: 'test',
        endpoint: 'https://example.test/asr',
      },
    })
    expect(v.verdict).toBe('match')
    expect(v.wer).toBe(0)
    expect(v.detail).toBeUndefined()
  })

  it('⭐ 年份与百分比归一：2026 ↔ twenty twenty-six、10% ↔ ten percent ⇒ match', async () => {
    const call = async (refText: string, transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const year = await call('In 2026 we start', 'In twenty twenty-six we start')
    expect(year.verdict).toBe('match')
    expect(year.detail).toBeUndefined()
    const percent = await call('Sales grew 10% this year', 'Sales grew ten percent this year')
    expect(percent.verdict).toBe('match')
    expect(percent.detail).toBeUndefined()
  })

  it('⭐ 重复词不拒收：原文 it 一次、转写 it it ⇒ match 并带回重复次数（暂不改分）', async () => {
    const v = await judgeReadingContent({
      refText: 'it is good',
      pcm: new Uint8Array(32000),
      deps: {
        fetchImpl: (async () => ok('it it is good')) as unknown as typeof fetch,
        apiKey: 'test',
        endpoint: 'https://example.test/asr',
      },
    })
    expect(v.verdict).toBe('match')
    expect(v.repetitions).toBe(1)
    expect(v.detail).toBeUndefined()
  })

  it('没有 key / HTTP 失败 / 空转写 ⇒ unknown 交给原门槛兜底（不误杀）', async () => {
    expect((await judgeReadingContent({ ...args, deps: { apiKey: '' } })).verdict).toBe('unknown')
    const bad = (async () => new Response('bad', { status: 500 })) as unknown as typeof fetch
    expect((await judgeReadingContent({ ...args, deps: { fetchImpl: bad, apiKey: 'test', endpoint: 'x' } })).verdict).toBe('unknown')
    const empty = (async () => ok('')) as unknown as typeof fetch
    expect((await judgeReadingContent({ ...args, deps: { fetchImpl: empty, apiKey: 'test', endpoint: 'x' } })).verdict).toBe('unknown')
  })
})

describe('ReadingMismatchError —— ASR 对不上时在调讯飞前抛出', () => {
  it('带 code 与具体错词正文', () => {
    const e = new ReadingMismatchError('the 你发成了de')
    expect(e.code).toBe('READING_MISMATCH')
    expect(e.message).toBe('the 你发成了de')
    expect(e).toBeInstanceOf(Error)
  })
})
