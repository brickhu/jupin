import { describe, expect, it } from 'vitest'

import { TERMS } from '../../../copy/zh-CN'
import { pointLedgerLabelOf, toPointLedgerRow } from './points-view'

/** 积分流水的文案 / 时间 / 符号（prd §7.6a：只增不减、不可花） */
describe('积分流水展示（points-view）', () => {
  it('⭐ reason 映射：朗读带难度、背单词、认不出兜底「积分奖励」', () => {
    expect(pointLedgerLabelOf({ reason: 'read_confirm', difficulty: 'A2' })).toBe('朗读挑战 · A2')
    expect(pointLedgerLabelOf({ reason: 'read_confirm' })).toBe('朗读挑战')
    expect(pointLedgerLabelOf({ reason: 'read_confirm', difficulty: null as never })).toBe('朗读挑战')
    expect(pointLedgerLabelOf({ reason: 'vocab_review' })).toBe('背单词复习')
    expect(pointLedgerLabelOf({ reason: 'something_new' })).toBe(TERMS.points + '奖励')
  })

  it('⭐ 只增不减：delta 恒显示 +N（绿），不存在出账', () => {
    const row = toPointLedgerRow(
      {
        id: 7,
        delta: 40,
        reason: 'read_confirm',
        refType: 'submission',
        refId: 's1',
        createdAt: '2026-12-25T01:00:00.000Z',
      },
      0,
    )
    expect(row).toMatchObject({ id: 7, label: '朗读挑战', deltaText: '+40', income: true })
    expect(row.timeText).toBeTruthy()
  })

  it('⭐ 时间优先 achievedAt（成就发生时刻）；缺了才退回 createdAt', () => {
    const now = Date.parse('2026-12-25T04:00:00.000Z')
    const createdAt = '2026-12-25T03:59:40.000Z'
    const achievedAt = '2026-12-24T03:00:00.000Z'
    const base = {
      id: 8,
      delta: 30,
      reason: 'read_confirm',
      refType: 'submission',
      refId: 's2',
      createdAt,
    }
    const withAchieved = toPointLedgerRow({ ...base, achievedAt }, now)
    expect(withAchieved.timeText).toBe('昨天 11:00')
    const noAchieved = toPointLedgerRow(
      { ...base, reason: 'vocab_review', refType: 'vocab_session', refId: 'v1' },
      now,
    )
    expect(noAchieved.timeText).toBe('刚刚')
  })
})
