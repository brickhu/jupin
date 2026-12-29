import { describe, expect, it } from 'vitest'

import {
  DIFFICULTY_FACTORS,
  DIFFICULTY_FACTOR_FALLBACK,
  difficultyFactorOf,
} from './difficulty-factor'

describe('difficultyFactorOf —— 积分与饼干共用的难度系数', () => {
  it('A1..C2 六档系数与用户 2026-12-30 定稿一致', () => {
    expect(DIFFICULTY_FACTORS).toEqual([0.55, 0.6, 0.75, 0.8, 0.95, 1])
    expect(DIFFICULTY_FACTOR_FALLBACK).toBe(0.55)
    expect(
      (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const).map((level) => difficultyFactorOf(level)),
    ).toEqual([0.55, 0.6, 0.75, 0.8, 0.95, 1])
  })

  it('难度为空 / 无法识别按 A1=0.55 兜底，不跳过系数', () => {
    expect(difficultyFactorOf(null)).toBe(0.55)
    expect(difficultyFactorOf(undefined)).toBe(0.55)
    expect(difficultyFactorOf('Z9')).toBe(0.55)
    expect(difficultyFactorOf('')).toBe(0.55)
  })
})
