import { describe, expect, it } from 'vitest'

import { padWordSegment, refinedWordSegmentOf, refineWordSegmentByEnvelope, rmsEnvelope, WORD_SEGMENT_MIN_MS } from './word-segment'

/** 造一段 10ms 一帧的包络：只有 [from,to) 帧是高能量 */
function envWith(n: number, from: number, to: number, loud = 0.2): number[] {
  return Array.from({ length: n }, (_, i) => (i >= from && i < to ? loud : 0.001))
}

describe('逐词回放 · 客户端波形修正', () => {
  it('rmsEnvelope：按 10ms 一块取 RMS；常量振幅 √(mean²) = 自身', () => {
    const samples = new Float32Array(1600).fill(0.5)
    const env = rmsEnvelope(samples, 16000)
    expect(env.length).toBe(10)
    expect(env[0]).toBeCloseTo(0.5, 5)
  })

  it('短词 the（100→160ms）至少扩到 200ms；只扩不缩', () => {
    const out = padWordSegment({ startMs: 2000, endMs: 2060 })
    expect(out.startMs).toBeLessThanOrEqual(2000)
    expect(out.endMs).toBeGreaterThanOrEqual(2060)
    expect(out.endMs - out.startMs).toBeGreaterThanOrEqual(WORD_SEGMENT_MIN_MS)
  })

  it('用包络把被切掉的头 / 尾找回来：原 1000→1300ms，声能实际从 960 到 1350ms', () => {
    const env = envWith(200, 96, 135) // 960–1350ms 有声音（搜索只向外看 50ms）
    const out = refineWordSegmentByEnvelope({ startMs: 1000, endMs: 1300 }, env)
    expect(out.startMs).toBeLessThanOrEqual(950)
    expect(out.endMs).toBeGreaterThanOrEqual(1350)
  })

  it('音尾被截：原词 2000–2300，声能到 2350 则尾部要扩到 2350 后', () => {
    const env = envWith(400, 200, 235) // 2000–2350 有声音（搜索只向外看 50ms）
    const out = refineWordSegmentByEnvelope({ startMs: 2000, endMs: 2300 }, env)
    expect(out.startMs).toBeLessThanOrEqual(2000)
    expect(out.endMs).toBeGreaterThanOrEqual(2350)
  })

  it('原本完整的词有 padding：前后各加余量，仍不会短于 200ms', () => {
    const env = envWith(200, 50, 80)
    const out = refineWordSegmentByEnvelope({ startMs: 500, endMs: 800 }, env)
    expect(out.startMs).toBeLessThanOrEqual(500)
    expect(out.endMs).toBeGreaterThanOrEqual(800)
  })

  it('零时长（漏读/增读没有区间）保持原样，不能凭空造出声音', async () => {
    expect(refineWordSegmentByEnvelope({ startMs: 29880, endMs: 29880 }, envWith(4000, 0, 100))).toEqual({ startMs: 29880, endMs: 29880 })
    await expect(refinedWordSegmentOf('/no-such.mp3', { startMs: 29880, endMs: 29880 })).resolves.toEqual({ startMs: 29880, endMs: 29880 })
  })

  it('音频解不出来时 fallback 仍是 padding 后的区间（短词能听、全段不出错）', async () => {
    const out = await refinedWordSegmentOf('/definitely/missing.mp3', { startMs: 2000, endMs: 2060 })
    expect(out.endMs - out.startMs).toBeGreaterThanOrEqual(WORD_SEGMENT_MIN_MS)
  })
})
