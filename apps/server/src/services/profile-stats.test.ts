import { describe, expect, it } from 'vitest'

import { buildLevelStats, buildWeeklyPoints, lastSevenDays } from './profile-stats'

describe('个人主页 · 近 7 日积分', () => {
  it('7 天固定为「今天往前 6 天 → 今天」', () => {
    expect(lastSevenDays('2026-12-25')).toEqual([
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
    ])
  })

  it('朗读积分按 submission.createdAt 归日（不是补记的 ledger 日）；背单词按 ledger 日', () => {
    const days = lastSevenDays('2026-12-25')
    const out = buildWeeklyPoints(
      [
        // 朗读：22 号读的，25 号才确认 —— 必须落在 22 号
        {
          delta: 36,
          ledgerAt: new Date('2026-12-25T02:00:00Z'),
          submissionAt: new Date('2026-12-22T02:00:00Z'),
        },
        // 背单词：没有 submission，按 ledger
        { delta: 8, ledgerAt: new Date('2026-12-25T01:00:00Z'), submissionAt: null },
        // 7 天之外：丢掉（不是归到今天）
        { delta: 99, ledgerAt: new Date('2026-12-18T10:00:00Z'), submissionAt: null },
      ],
      days,
    )
    expect(out[3]).toBe(36)
    expect(out[6]).toBe(8)
    expect(out.reduce((a, b) => a + b, 0)).toBe(44)
  })
})

describe('个人主页 · CEFR 金句参与统计', () => {
  it('只按固定六档输出；没有参与的档 count=0、min/max 是 null', () => {
    const out = buildLevelStats([
      { difficulty: 'A1', bestScore: '98.6' },
      { difficulty: 'A1', bestScore: '82.4' },
      { difficulty: 'B2', bestScore: 90 },
      { difficulty: null, bestScore: 70 },
    ])
    expect(out.map((r) => r.level)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(out[0]).toEqual({ level: 'A1', count: 2, minScore: 82.4, maxScore: 98.6 })
    expect(out[1]).toEqual({ level: 'A2', count: 0, minScore: null, maxScore: null })
    expect(out[3]).toEqual({ level: 'B2', count: 1, minScore: 90, maxScore: 90 })
  })
})
