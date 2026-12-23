import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SCORE_SOUND_COUNT, SCORE_SOUND_SRCS, scoreSoundIndex, scoreSoundSrcOf } from './score-sound'

const srcOf = (file: string) => '/assets/score-sound/' + file

describe('scoreSoundIndex / scoreSoundSrcOf —— 出分音效按总分十档', () => {
  it('⭐ 每 10 分一档，按用户给的 10 个文件顺序：0–9 → 01 … 90–100 → 10', () => {
    const cases: [number, string][] = [
      [0, '01_score_00-09.mp3'],
      [9.9, '01_score_00-09.mp3'],
      [10, '02_score_10-19.mp3'],
      [19.9, '02_score_10-19.mp3'],
      [20, '03_score_20-29.mp3'],
      [29.9, '03_score_20-29.mp3'],
      [30, '04_score_30-39.mp3'],
      [39.9, '04_score_30-39.mp3'],
      [40, '05_score_40-49.mp3'],
      [49.9, '05_score_40-49.mp3'],
      [50, '06_score_50-59.mp3'],
      [59.9, '06_score_50-59.mp3'],
      [60, '07_score_60-69.mp3'],
      [69.9, '07_score_60-69.mp3'],
      [70, '08_score_70-79.mp3'],
      [79.9, '08_score_70-79.mp3'],
      [80, '09_score_80-89.mp3'],
      [89.9, '09_score_80-89.mp3'],
      [90, '10_score_90-100.mp3'],
      [99.9, '10_score_90-100.mp3'],
      [100, '10_score_90-100.mp3'],
    ]
    for (const [score, file] of cases) expect(scoreSoundSrcOf(score), String(score)).toBe(srcOf(file))
  })

  it('⭐ 按界面显示的一位小数总分取档：89.96 显示 90.0 → 第 10 个，89.94 → 第 9 个', () => {
    expect(scoreSoundSrcOf(89.96)).toBe(srcOf('10_score_90-100.mp3'))
    expect(scoreSoundSrcOf(89.94)).toBe(srcOf('09_score_80-89.mp3'))
    expect(scoreSoundSrcOf(9.96)).toBe(srcOf('02_score_10-19.mp3'))
    expect(scoreSoundSrcOf(9.94)).toBe(srcOf('01_score_00-09.mp3'))
  })

  it('越界夹在 0–100；缺分 / 非有限数 ⇒ null / 空串（不冒充 0 分档）', () => {
    expect(scoreSoundIndex(-3)).toBe(0)
    expect(scoreSoundIndex(120)).toBe(SCORE_SOUND_COUNT - 1)
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(scoreSoundIndex(v)).toBeNull()
      expect(scoreSoundSrcOf(v)).toBe('')
    }
  })

  it('⭐ 十档素材都在包内：正好 10 个不同文件，且每个都有内容', () => {
    expect(SCORE_SOUND_COUNT).toBe(10)
    expect(SCORE_SOUND_SRCS).toHaveLength(10)
    expect(new Set(SCORE_SOUND_SRCS).size).toBe(10)
    for (const src of SCORE_SOUND_SRCS) {
      const file = fileURLToPath(new URL('../assets/score-sound/' + src.split('/').pop(), import.meta.url))
      expect(existsSync(file), '缺音频：' + src).toBe(true)
      expect(statSync(file).size).toBeGreaterThan(1000)
    }
  })
})
