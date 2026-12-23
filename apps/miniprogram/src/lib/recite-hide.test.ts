import { describe, expect, it } from 'vitest'

import { pickReciteMask, RECITE_HIDE_MAX, reciteHideCount } from './recite-hide'

/** 确定性 rng（mulberry32）：把种子映射到 [0,1)，只用于测试抽样分布 */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('reciteHideCount —— 隐藏词数量', () => {
  it('⭐ 30% 四舍五入；不足 1 个按 1 个，封顶 10 个', () => {
    expect(reciteHideCount(1)).toBe(1)
    expect(reciteHideCount(2)).toBe(1)
    expect(reciteHideCount(4)).toBe(1)
    expect(reciteHideCount(5)).toBe(2)
    expect(reciteHideCount(10)).toBe(3)
    expect(reciteHideCount(15)).toBe(5)
    expect(reciteHideCount(20)).toBe(6)
    expect(reciteHideCount(33)).toBe(10)
    /** 超过 33 个词后封顶，不跟着 30% 继续涨 */
    expect(reciteHideCount(34)).toBe(10)
    expect(reciteHideCount(40)).toBe(10)
    expect(reciteHideCount(100)).toBe(RECITE_HIDE_MAX)
  })

  it('0 / 非法词数不隐藏；任何词数下隐藏数都在 [1, min(词数, 10)]', () => {
    expect(reciteHideCount(0)).toBe(0)
    expect(reciteHideCount(-3)).toBe(0)
    expect(reciteHideCount(Number.NaN)).toBe(0)
    for (let n = 1; n <= 120; n++) {
      const k = reciteHideCount(n)
      expect(k).toBeGreaterThanOrEqual(1)
      expect(k).toBeLessThanOrEqual(Math.min(n, RECITE_HIDE_MAX))
    }
  })
})

describe('pickReciteMask —— 抽词掩码', () => {
  it('掩码与词数等长，true 的数量 = reciteHideCount', () => {
    for (let n = 0; n <= 60; n++) {
      const mask = pickReciteMask(n, seeded(n + 7))
      expect(mask).toHaveLength(n)
      expect(mask.filter(Boolean)).toHaveLength(reciteHideCount(n))
    }
  })

  it('⭐ 纯随机：相邻、首尾、所有位置都可能被抽中（没有固定避开的位置）', () => {
    const counts = new Array(12).fill(0)
    for (let s = 1; s <= 4000; s++) {
      const mask = pickReciteMask(12, seeded(s))
      expect(mask.filter(Boolean)).toHaveLength(4)
      mask.forEach((hit, i) => {
        if (hit) counts[i] += 1
      })
    }
    /** 12 个词里抽 4 个 => 每个位置期望 1/3；均匀性只做宽松区间（约 ±15%） */
    for (const c of counts) {
      expect(c).toBeGreaterThan(4000 / 3 * 0.85)
      expect(c).toBeLessThan(4000 / 3 * 1.15)
    }
    /** 确实出现过相邻两个词同时隐藏（纯随机，不人为隔开） */
    let adjacentSeen = false
    for (let s = 1; s <= 200; s++) {
      const mask = pickReciteMask(12, seeded(s))
      if (mask.some((hit, i) => hit && mask[i + 1])) adjacentSeen = true
    }
    expect(adjacentSeen).toBe(true)
  })

  it('rng 极小 ⇒ 先抽前面的词；rng 接近 1 ⇒ 后抽到前面的，整组仍恰好 n 个', () => {
    const low = pickReciteMask(10, () => 0)
    expect(low.filter(Boolean)).toHaveLength(3)
    expect(low.slice(0, 3)).toEqual([true, true, true])
    const high = pickReciteMask(10, () => 0.999999)
    expect(high.filter(Boolean)).toHaveLength(3)
    expect(high.slice(7)).toEqual([true, true, true])
  })

  it('单词语句隐藏唯一一个词；空句给空掩码；非法输入不炸', () => {
    expect(pickReciteMask(1, () => 0.5)).toEqual([true])
    expect(pickReciteMask(0, () => 0.5)).toEqual([])
    expect(pickReciteMask(Number.NaN, () => 0.5)).toEqual([])
    expect(pickReciteMask(-2, () => 0.5)).toEqual([])
  })
})
