import { describe, expect, it } from 'vitest'
import type { ScoreParts } from '@jushuo/shared'
import { renderParts } from './score-parts'

const v4 = {
  version: 'v4', standard: 72.6, accuracy: 90.9, fluency: 95.5,
  wordMean: 90, syllableMean: 80, pitch: 70, completeness: 95,
  vocabulary: 90, weakness: 62, wordCorrect: 83, gates: [],
} as unknown as ScoreParts

describe('结果页三项 —— 韵律 / 精准 / 流利', () => {
  it('只展示 3 项，不展示词汇/完整等后台维度', () => {
    expect(renderParts(v4).map((d) => d.label)).toEqual(['韵律', '精准', '流利'])
  })

  it('老成绩没有 standard ⇒ 韵律显示「—」，不拿别的分冒充', () => {
    const old = { accuracy: 88, fluency: 90, vocabulary: 80, completeness: 100 } as unknown as ScoreParts
    const dims = renderParts(old)
    expect(dims.map((d) => d.label)).toEqual(['韵律', '精准', '流利'])
    expect(dims[0]?.value).toBe('—')
    expect(dims[1]?.value).toBe('88.0')
    expect(dims[2]?.value).toBe('90.0')
  })
})
