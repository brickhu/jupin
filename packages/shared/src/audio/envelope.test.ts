import { describe, expect, it } from 'vitest'

import { ENVELOPE_FRAME_MS, envelopeOfPcm16, levelsOfPcm16 } from './envelope'

/** 造一段 16bit 小端 PCM：每段采样数 × 幅度 */
function pcmOf(segments: Array<{ samples: number; amp: number }>): Uint8Array {
  const total = segments.reduce((n, s) => n + s.samples, 0)
  const bytes = new Uint8Array(total * 2)
  let at = 0
  for (const seg of segments) {
    for (let i = 0; i < seg.samples; i++) {
      /** ⚠️ 交替正负：RMS 要的是能量，直流分量不该被当成响度 */
      const v = Math.round((i % 2 === 0 ? seg.amp : -seg.amp) * 32767)
      bytes[at * 2] = v & 0xff
      bytes[at * 2 + 1] = (v >> 8) & 0xff
      at++
    }
  }
  return bytes
}

describe('levelsOfPcm16 —— 响度包络（渐变光的明暗）', () => {
  it('1 秒 = 10 格（16000 采样 / 每格 1600）', () => {
    const levels = levelsOfPcm16(pcmOf([{ samples: 16_000, amp: 0.5 }]))
    expect(levels.length).toBe(16_000 / Math.round((16_000 * ENVELOPE_FRAME_MS) / 1000))
  })

  it('安静段明显暗于响亮段（归一化用 95 分位，不被最大值拉平）', () => {
    /** 5 格很轻 + 5 格很响；响亮段占一半 ⇒ 95 分位落在响的那一侧 */
    const levels = levelsOfPcm16(
      pcmOf([
        { samples: 4_000, amp: 0.05 },
        { samples: 6_000, amp: 0.4 },
        { samples: 6_000, amp: 1 },
      ]),
    )
    expect(levels.length).toBe(10)
    const quiet = levels.slice(0, 2)
    const loud = levels.slice(7)
    for (const v of quiet) expect(v).toBeLessThan(0.2)
    for (const v of loud) expect(v).toBeGreaterThan(0.9)
    /** 真的"有变化"—— 全 1 或全 0 就是包络坏掉的样子 */
    expect(new Set(levels).size).toBeGreaterThan(2)
  })

  it('全静音 ⇒ 全 0（不是 NaN，也不会被噪声放大）', () => {
    const levels = levelsOfPcm16(pcmOf([{ samples: 3_200, amp: 0 }]))
    expect(levels.length).toBe(2)
    expect(levels.every((v) => v === 0)).toBe(true)
  })

  it('空 PCM ⇒ 空数组（调用方据此判定"没有包络"）', () => {
    expect(levelsOfPcm16(new Uint8Array(0))).toEqual([])
  })

  it('envelopeOfPcm16 同时给出 frameMs 与 levels', () => {
    const env = envelopeOfPcm16(pcmOf([{ samples: 1_600, amp: 0.3 }]))
    expect(env.frameMs).toBe(ENVELOPE_FRAME_MS)
    expect(env.levels.length).toBe(1)
  })
})
