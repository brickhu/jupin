import { describe, expect, it } from 'vitest'
import { INFINITE_ENERGY_BG, INFINITE_ENERGY_FG, infiniteEnergyFlashStep } from './flashies-steps'

describe('无限能量激活 flash 的共享步骤', () => {
  it('标题 / desc（带时分失效）/ 配色 / infinity scene 只有这一份', () => {
    const until = new Date(2026, 11, 20, 9, 5).toISOString()
    const step = infiniteEnergyFlashStep(until)
    expect(step.title).toBe('无限能量激活')
    expect(step.content).toBe('2026年12月20日09:05失效')
    expect(step.scene).toBe('infinity')
    expect(step.theme).toEqual({ bg: '#502C8E', fg: INFINITE_ENERGY_FG })
    expect(INFINITE_ENERGY_BG).toBe('#502C8E')
    expect(step.key).toBe('infinity')
    expect(step.confirm?.text).toBe('我知道了')
  })

  it('缺 until 时 desc 为空串（不编假日期），但标题 / scene 仍在', () => {
    const step = infiniteEnergyFlashStep(null)
    expect(step.content).toBe('')
    expect(step.title).toBe('无限能量激活')
    expect(step.scene).toBe('infinity')
  })
})
