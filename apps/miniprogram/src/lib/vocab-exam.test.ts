import { describe, expect, it } from 'vitest'

import { examCountdownTextOf } from './vocab-exam'

describe('examCountdownTextOf —— 小考倒计时', () => {
  it('24 小时 = 24小时0分（完成时倒计时重置）', () => {
    expect(examCountdownTextOf(24 * 60 * 60_000)).toBe('24小时0分')
  })
  it('5 小时 4 分', () => {
    expect(examCountdownTextOf((5 * 60 + 4) * 60_000)).toBe('5小时4分')
  })
  it('不足 1 小时只显示分钟', () => {
    expect(examCountdownTextOf(23 * 60_000)).toBe('23分')
  })
  it('最后 30 秒不退化成 0 分', () => {
    expect(examCountdownTextOf(30_000)).toBe('1分')
  })
  it('到点 / 负数 / 无效值 = 0分', () => {
    expect(examCountdownTextOf(0)).toBe('0分')
    expect(examCountdownTextOf(-1)).toBe('0分')
    expect(examCountdownTextOf(Number.NaN)).toBe('0分')
  })
})
