import { describe, expect, it } from 'vitest'

import type { F0Frame } from './f0'
import { compareProsody } from './prosody'

/** 用半音偏移造一条 F0 轨迹：0 = 200Hz */
function track(offsets: number[], stepMs = 20): F0Frame[] {
  return offsets.map((v, i) => ({
    timeMs: i * stepMs,
    f0: 200 * 2 ** (v / 12),
    confidence: 1,
  }))
}

const flat = Array.from({ length: 40 }, () => 0)
const falling = Array.from({ length: 40 }, (_, i) => -i * 0.15)
const rising = Array.from({ length: 40 }, (_, i) => i * 0.15)

describe('compareProsody —— 整句语调', () => {
  it('两条完全相同的轨迹 → 100', () => {
    const r = compareProsody(track(falling), track(falling))
    expect(r?.score).toBe(100)
    expect(r?.contour).toBe(100)
    expect(r?.range).toBe(100)
    expect(r?.final).toBe(100)
  })

  it('用户平、参考下降 → 句末分低', () => {
    const r = compareProsody(track(flat), track(falling))
    expect(r).not.toBeNull()
    expect(r?.final ?? 100).toBeLessThan(90)
  })

  it('用户上升、参考下降 → 曲线分低', () => {
    const r = compareProsody(track(rising), track(falling))
    expect(r).not.toBeNull()
    expect(r?.contour ?? 100).toBeLessThan(80)
  })

  it('voiced 帧太少 → null', () => {
    const few = Array.from({ length: 4 }, () => ({ timeMs: 0, f0: 200, confidence: 1 }))
    expect(compareProsody(few, track(flat))).toBeNull()
  })

  it('静音轨迹 → null', () => {
    const silent = Array.from({ length: 40 }, (_, i) => ({ timeMs: i * 20, f0: null, confidence: 0 }))
    expect(compareProsody(silent, track(flat))).toBeNull()
  })
})
