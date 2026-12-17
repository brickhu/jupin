import { describe, expect, it } from 'vitest'

import { assertRealTiming, fingerprintOf, parseSseEvent } from './qwen-tts'

/**
 * 夹具抄的是**真实返回**（2026-12-11 dump，HTTP SSE）：
 *   sentence-synthesis 带 base64 分片；sentence-end 带整句 words。
 * ⚠️ HTTP 的标点挂在**下一个**词上（`". He"` / `", so"`）—— 见 qwen-tts.ts 文件头 ①。
 */
function block(payload: unknown): string {
  return 'event:result\ndata:' + JSON.stringify(payload) + '\n\n'
}

describe('parseSseEvent', () => {
  it('sentence-synthesis 取出音频分片', () => {
    const evt = parseSseEvent(
      block({
        output: {
          type: 'sentence-synthesis',
          audio: { data: Buffer.from('abc').toString('base64') },
        },
      }),
    )
    expect(evt?.audio).toBe(Buffer.from('abc').toString('base64'))
    expect(evt?.words).toBeUndefined()
  })

  it('sentence-end 取出整句时间戳（标点挂在下一个词上，原样保留）', () => {
    const evt = parseSseEvent(
      block({
        output: {
          type: 'sentence-end',
          sentence: {
            index: 0,
            words: [
              { text: 'sleep', begin_time: 2000, end_time: 2320 },
              { text: '. He', begin_time: 2800, end_time: 3120 },
            ],
          },
        },
      }),
    )
    expect(evt?.words).toEqual([
      { text: 'sleep', begin_time: 2000, end_time: 2320 },
      { text: '. He', begin_time: 2800, end_time: 3120 },
    ])
  })

  it('心跳 / 非 JSON 返回 null（不许毁掉整次合成）', () => {
    expect(parseSseEvent(':HTTP_STATUS/200\n')).toBeNull()
    expect(parseSseEvent('data:{not json}\n\n')).toBeNull()
    expect(parseSseEvent(block({ request_id: 'x' }))).toBeNull()
  })

  it('HTTP 200 但流里报错 → error（不是静默空音频）', () => {
    const evt = parseSseEvent(block({ code: 'InvalidParameter', message: 'engine failed' }))
    expect(evt?.error).toContain('InvalidParameter')
  })
})

describe('assertRealTiming', () => {
  it('等分时间戳要抛（引擎对 Don\'t 开头那类句子会退化成等分）', () => {
    const equal = [0, 480, 960, 1440].map((t) => ({ text: 'w', start: t / 1000, end: (t + 480) / 1000 }))
    expect(() => assertRealTiming(equal)).toThrow(/等分时间戳/)
  })

  it('真实时间戳通过', () => {
    const real = [0, 160, 480, 960].map((t, i) => ({
      text: 'w',
      start: t / 1000,
      end: (t + [160, 320, 480, 240][i]!) / 1000,
    }))
    expect(() => assertRealTiming(real)).not.toThrow()
  })

  it('3 个词以内不判（短句本来就可能接近等长）', () => {
    const three = [0, 400, 800].map((t) => ({ text: 'w', start: t / 1000, end: (t + 400) / 1000 }))
    expect(() => assertRealTiming(three)).not.toThrow()
  })
})

describe('fingerprintOf · rate', () => {
  it('默认 rate=1 的旧指纹不变；非默认 rate 进入指纹，旧缓存不会误命中', () => {
    const old = fingerprintOf('Same sentence.', 'Donna_v3.1', 'Calm.', 'qwen-audio-3.1-tts-flash')
    expect(fingerprintOf('Same sentence.', 'Donna_v3.1', 'Calm.', 'qwen-audio-3.1-tts-flash', 1)).toBe(old)
    const faster = fingerprintOf('Same sentence.', 'Donna_v3.1', 'Calm.', 'qwen-audio-3.1-tts-flash', 1.35)
    expect(faster).not.toBe(old)
    expect(faster).toContain(':rate=1.35:')
  })
})
