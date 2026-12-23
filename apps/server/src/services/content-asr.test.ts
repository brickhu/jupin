import { describe, expect, it, vi } from 'vitest'

import { CONTENT_ASR_MODEL, invalidAfterContent, judgeReadingContent } from './content-asr'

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

  it('没有 key / HTTP 失败 / 空转写 ⇒ unknown 交给原门槛兜底（不误杀）', async () => {
    expect((await judgeReadingContent({ ...args, deps: { apiKey: '' } })).verdict).toBe('unknown')
    const bad = (async () => new Response('bad', { status: 500 })) as unknown as typeof fetch
    expect((await judgeReadingContent({ ...args, deps: { fetchImpl: bad, apiKey: 'test', endpoint: 'x' } })).verdict).toBe('unknown')
    const empty = (async () => ok('')) as unknown as typeof fetch
    expect((await judgeReadingContent({ ...args, deps: { fetchImpl: empty, apiKey: 'test', endpoint: 'x' } })).verdict).toBe('unknown')
  })
})

describe('invalidAfterContent —— content verdict 对讯飞 invalid 的覆盖', () => {
  it('match 覆盖 PRONUNCIATION_ERROR / INCOMPLETE_READING，只要不是乱读就出分', () => {
    expect(invalidAfterContent('PRONUNCIATION_ERROR', true, 'match')).toBeNull()
    expect(invalidAfterContent('INCOMPLETE_READING', true, 'match')).toBeNull()
  })
  it('mismatch 一律 READING_MISMATCH（即使讯飞原本没报错）', () => {
    expect(invalidAfterContent(null, true, 'mismatch')).toBe('READING_MISMATCH')
    expect(invalidAfterContent('PRONUNCIATION_ERROR', true, 'mismatch')).toBe('READING_MISMATCH')
  })
  it('unknown 保留原讯飞判；match 但连词级都没有仍不通过', () => {
    expect(invalidAfterContent('PRONUNCIATION_ERROR', true, 'unknown')).toBe('PRONUNCIATION_ERROR')
    expect(invalidAfterContent('CONTENT_MISMATCH', false, 'match')).toBe('CONTENT_MISMATCH')
  })
})
