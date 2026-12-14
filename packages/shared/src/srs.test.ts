import { describe, expect, it } from 'vitest'

import {
  SRS_DEFAULT_EASE,
  SRS_MAX_EASE,
  SRS_MIN_EASE,
  SRS_INITIAL,
  easeFromStored,
  easeToStored,
  srsNext,
  srsQualityOf,
} from './srs'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 14, 4, 0, 0)

describe('srsQualityOf —— 对错 + 用时 → 质量分', () => {
  it('答错一律 1（多快都没用）', () => {
    expect(srsQualityOf(false, 500)).toBe(1)
    expect(srsQualityOf(false, undefined)).toBe(1)
  })

  it('答对：≤4 秒 5 / ≤10 秒 4 / 更慢 3', () => {
    expect(srsQualityOf(true, 3_999)).toBe(5)
    expect(srsQualityOf(true, 4_000)).toBe(5)
    expect(srsQualityOf(true, 5_000)).toBe(4)
    expect(srsQualityOf(true, 10_000)).toBe(4)
    expect(srsQualityOf(true, 10_001)).toBe(3)
  })

  it('用时缺失按"正常"（4），不是按 0 秒判成脱口而出', () => {
    expect(srsQualityOf(true, undefined)).toBe(4)
    expect(srsQualityOf(true, Number.NaN)).toBe(4)
  })
})

describe('srsNext —— SM-2 的间隔与难度因子', () => {
  it('第一次答对：间隔 1 天，reps=1，ease 从 2.5 涨到 2.6', () => {
    const { state, dueAt } = srsNext(SRS_INITIAL, 5, NOW)
    expect(state).toEqual({ ease: 2.6, intervalDays: 1, repetitions: 1, lapses: 0 })
    expect(dueAt).toBe(NOW + DAY)
  })

  it('第二次答对：间隔 6 天（原版的固定第二档）', () => {
    const first = srsNext(SRS_INITIAL, 5, NOW)
    const second = srsNext(first.state, 5, NOW)
    expect(second.state.intervalDays).toBe(6)
    expect(second.state.repetitions).toBe(2)
    expect(second.dueAt).toBe(NOW + 6 * DAY)
  })

  it('第三次起：间隔 = 上次间隔 × 旧 ease（不是更新后的 ease）', () => {
    const second = srsNext(srsNext(SRS_INITIAL, 5, NOW).state, 5, NOW)
    // 旧 ease 2.7 ⇒ round(6 × 2.7) = 16；本回答对后 ease 仍是 2.7（质量 4 不加不减）
    const third = srsNext(second.state, 4, NOW)
    expect(second.state.ease).toBe(2.7)
    expect(third.state.intervalDays).toBe(16)
    expect(third.state.ease).toBe(2.7)
    expect(third.state.repetitions).toBe(3)
  })

  it('答错：间隔回 1 天、reps 归零、lapses+1、ease 下调 0.54', () => {
    const prev = { ease: 2.7, intervalDays: 16, repetitions: 3, lapses: 0 }
    const { state } = srsNext(prev, 1, NOW)
    expect(state.intervalDays).toBe(1)
    expect(state.repetitions).toBe(0)
    expect(state.lapses).toBe(1)
    expect(state.ease).toBe(2.16)
  })

  it('ease 有下限（1.3）与上限（3.0）', () => {
    let s = { ease: SRS_DEFAULT_EASE, intervalDays: 1, repetitions: 1, lapses: 0 }
    for (let i = 0; i < 20; i++) s = srsNext(s, 1, NOW).state
    expect(s.ease).toBe(SRS_MIN_EASE)

    let t = { ease: SRS_DEFAULT_EASE, intervalDays: 1, repetitions: 3, lapses: 0 }
    for (let i = 0; i < 20; i++) t = srsNext(t, 5, NOW).state
    expect(t.ease).toBe(SRS_MAX_EASE)
  })

  it('间隔至少 1 天（脏数据 interval=0 也不会算出 0）', () => {
    const { state, dueAt } = srsNext(
      { ease: 2.5, intervalDays: 0, repetitions: 3, lapses: 0 },
      4,
      NOW,
    )
    expect(state.intervalDays).toBeGreaterThanOrEqual(1)
    expect(dueAt).toBeGreaterThan(NOW)
  })

  it('质量分被夹到 0–5；非法 nowMs 直接报错', () => {
    expect(srsNext(SRS_INITIAL, 99, NOW).quality).toBe(5)
    expect(srsNext(SRS_INITIAL, -3, NOW).quality).toBe(0)
    expect(() => srsNext(SRS_INITIAL, 4, Number.NaN)).toThrow()
  })
})

describe('ease 的存库换算', () => {
  it('2.5 ↔ 250；脏数据回默认值', () => {
    expect(easeToStored(2.5)).toBe(250)
    expect(easeFromStored(250)).toBe(2.5)
    expect(easeFromStored(0)).toBe(SRS_DEFAULT_EASE)
    expect(easeFromStored(Number.NaN)).toBe(SRS_DEFAULT_EASE)
  })

  it('存库也会夹到合法区间（端上乱传也写不出 9.9）', () => {
    expect(easeToStored(9.9)).toBe(300)
    expect(easeToStored(-1)).toBe(130)
  })
})
