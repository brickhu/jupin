import { describe, expect, it } from 'vitest'

import { compareWordStats } from './data-audit'

describe('B503 单词统计审计比对', () => {
  it('识别缺失 / 旧词形多余 / 数值不符 / 非法行 / 归一后重复', () => {
    const diff = compareWordStats(
      [
        { word: 'it', count: 2, scoreSum: 160 },
        { word: 'is', count: 2, scoreSum: 170 },
      ],
      [
        { word: 'it', readCount: 1, scoreSum: 80 },
        { word: 'Its', readCount: 1, scoreSum: 80 },
        { word: 'its', readCount: 0, scoreSum: 0 },
      ],
    )
    expect(diff.missing).toEqual(['is'])
    expect(diff.mismatched).toEqual(['it'])
    expect(diff.extra.sort()).toEqual(['Its', 'its'])
    expect(diff.malformed).toEqual(['its'])
    expect(diff.duplicateNormalized).toEqual(['its×2'])
  })

  it('完全一致时五项都为空', () => {
    expect(
      compareWordStats(
        [{ word: 'its', count: 1, scoreSum: 85 }],
        [{ word: 'its', readCount: 1, scoreSum: 85 }],
      ),
    ).toEqual({ missing: [], extra: [], mismatched: [], malformed: [], duplicateNormalized: [] })
  })
})
