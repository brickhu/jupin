import { describe, expect, it } from 'vitest'

import { f0Track, voicedF0 } from './f0'

function sine(hz: number, seconds = 1, sampleRate = 16000): Float32Array {
  const n = Math.round(seconds * sampleRate)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * hz * i) / sampleRate) * 0.3
  return out
}

describe('f0Track —— YIN 基频提取', () => {
  it('200Hz 正弦：中位 F0 接近 200', () => {
    const frames = f0Track(sine(200))
    const vals = voicedF0(frames)
    expect(vals.length).toBeGreaterThan(30)
    const median = vals[Math.floor(vals.length / 2)] as number
    expect(median).toBeGreaterThan(190)
    expect(median).toBeLessThan(210)
  })

  it('300Hz 正弦：中位 F0 接近 300', () => {
    const vals = voicedF0(f0Track(sine(300)))
    const median = vals[Math.floor(vals.length / 2)] as number
    expect(median).toBeGreaterThan(285)
    expect(median).toBeLessThan(315)
  })

  it('静音：全部 f0 = null', () => {
    const frames = f0Track(new Float32Array(16000))
    expect(frames.every((f) => f.f0 === null)).toBe(true)
  })

  it('采样率/区间不合法时抛错', () => {
    expect(() => f0Track(sine(200), { sampleRate: 0 })).toThrow()
    expect(() => f0Track(sine(200), { minHz: 400, maxHz: 60 })).toThrow()
  })
})
