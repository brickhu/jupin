import { describe, expect, it } from 'vitest'

import { shouldFlashStreak } from './streak-flash'

describe('shouldFlashStreak —— 确认后是否弹连战屏', () => {
  it('⭐ 今天已计入 + 前端快照还没参与 ⇒ 弹', () => {
    expect(shouldFlashStreak({ readToday: true }, false)).toBe(true)
  })

  it('⭐⭐ 隔天确认昨天的待确认成绩：readToday=false，即使 streakDone=false 也不弹', () => {
    expect(shouldFlashStreak({ readToday: false }, false)).toBe(false)
  })

  it('今天已经弹过/已参与 ⇒ 不再弹', () => {
    expect(shouldFlashStreak({ readToday: true }, true)).toBe(false)
    expect(shouldFlashStreak({ readToday: false }, true)).toBe(false)
  })

  it('旧服务端没有 streak ⇒ 不弹', () => {
    expect(shouldFlashStreak(undefined, false)).toBe(false)
    expect(shouldFlashStreak(null, false)).toBe(false)
  })
})
