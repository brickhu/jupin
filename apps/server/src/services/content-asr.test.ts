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
    expect(v.similarity).toBe(1)
    expect(v.wer).toBe(0)
  })

  it('对不上原文 ⇒ mismatch（如读别的句子 / 乱发音）', async () => {
    const v = await judgeReadingContent({
      ...args,
      deps: { fetchImpl: (async () => ok('This is a completely different sentence entirely')) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
    })
    expect(v.verdict).toBe('mismatch')
    expect(v.similarity).toBeLessThan(0.79)
    expect(v.wer).toBeGreaterThan(0.2)
    expect(v.detail).toContain('你发成了')
  })

  it('⭐⭐ 词级相似度 >79%：20 词错 4 个 = 80% ⇒ match；错 5 个 = 75% ⇒ mismatch', async () => {
    const refText = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'
    const call = async (transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const words = refText.split(' ')
    const withWrong = (k: number) => words.map((w, i) => (i >= words.length - k ? 'wrong' + i : w)).join(' ')
    const within = await call(withWrong(4))
    expect(within.verdict).toBe('match')
    expect(within.similarity).toBe(0.8)
    expect(within.detail).toBeUndefined()

    const over = await call(withWrong(5))
    expect(over.verdict).toBe('mismatch')
    expect(over.similarity).toBe(0.75)
    expect(over.detail).toContain('你发成了')
  })

  it('⭐ 短句 4 词错 1 个 = 75% ⇒ mismatch；5 词错 1 个 = 80% ⇒ match', async () => {
    const call = async (refText: string, transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const four = await call('Simplicity is ultimate sophistication', 'Simplicity is ultimate wrong')
    expect(four.verdict).toBe('mismatch')
    expect(four.similarity).toBe(0.75)
    expect(four.detail).toContain('sophistication 你发成了wrong')

    const five = await call('Simplicity is the ultimate wrongish', 'Simplicity is the ultimate wrong')
    expect(five.verdict).toBe('match')
    expect(five.similarity).toBe(0.8)
  })

  it('⭐ 相同词错两次不特殊去重：7 词错两处 the 的相似度 5/7≈71.4% ⇒ mismatch', async () => {
    const v = await judgeReadingContent({
      refText: 'the cat and the dog ran fast',
      pcm: new Uint8Array(32000),
      deps: { fetchImpl: (async () => ok('a cat and a dog ran fast')) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
    })
    expect(v.verdict).toBe('mismatch')
    expect(v.similarity).toBeCloseTo(1 - 2 / 7, 4)
    expect(v.wer).toBeCloseTo(2 / 7, 4)
    expect(v.detail).not.toBeUndefined()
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

  it('⭐ 硬门槛（非英文语言）：法语 / 西班牙语 / 德语 / 俄语 / 中文都在相似度前直接 mismatch', async () => {
    for (const transcript of ['Bonjour tout le monde', 'Hola, cómo estás', 'Guten Morgen', 'привет мир', '你好世界']) {
      const v = await judgeReadingContent({
        ...args,
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
      expect(v.verdict).toBe('mismatch')
      expect(v.detail).toContain('非英文')
    }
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

  it('⭐ 重复词按通用编辑距离计入：短句 it it is good (3/4=75%) ⇒ mismatch 但记录 repetitions；长句多读1个 ≈88.9% ⇒ match', async () => {
    const call = async (refText: string, transcript: string) =>
      judgeReadingContent({
        refText,
        pcm: new Uint8Array(32000),
        deps: { fetchImpl: (async () => ok(transcript)) as unknown as typeof fetch, apiKey: 'test', endpoint: 'https://example.test/asr' },
      })
    const short = await call('it is good', 'it it is good')
    expect(short.verdict).toBe('mismatch')
    expect(short.similarity).toBe(0.75)
    expect(short.repetitions).toBe(1)
    expect(short.detail).toBeDefined()

    const long = await call('it is good to read books every day', 'it it is good to read books every day')
    expect(long.verdict).toBe('match')
    expect(long.similarity).toBeCloseTo(1 - 1 / 9, 4)
    expect(long.repetitions).toBe(1)
    expect(long.detail).toBeUndefined()
  })

  it('没有 key / HTTP 失败 / 空转写 ⇒ unknown，调用方按网络失败处理', async () => {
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
