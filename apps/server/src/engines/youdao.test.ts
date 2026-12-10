import { describe, expect, it } from 'vitest'

import { parseYoudaoResponse } from './youdao'

describe('parseYoudaoResponse —— 有道 iseapi 映射', () => {
  it('三维、词、音素、时间戳都映射到我们的 ScoreResult', () => {
    const r = parseYoudaoResponse({
      errorCode: '0',
      overall: 91.5,
      pronunciation: 89.5,
      fluency: 94.7,
      integrity: 100,
      speed: 150,
      words: [
        {
          word: 'Figure',
          IPA: 'ˈfɪɡjər',
          pronunciation: 85.3,
          start: 0.03,
          end: 0.39,
          phonemes: [
            { phoneme: 'f', pronunciation: 90, judge: true, start: 0.03, end: 0.15 },
            { phoneme: 'ɪ', pronunciation: 60, judge: false, calibration: 'e', prominence: 0.4, stressRef: true, stressDetect: false, start: 0.15, end: 0.21 },
          ],
        },
      ],
    })
    expect(r.total).toBe(91.5)
    expect(r.dimensions).toEqual({ accuracy: 89.5, fluency: 94.7, standard: 0, integrity: 100 })
    expect(r.words?.[0]?.word).toBe('Figure')
    expect(r.words?.[0]?.startMs).toBe(30)
    expect(r.words?.[0]?.endMs).toBe(390)
    expect(r.words?.[0]?.dp).toBe('mispronunciation')
    expect(r.words?.[0]?.ipa).toBe('ˈfɪɡjər')
    expect(r.words?.[0]?.badPhones).toEqual(['ɪ'])
    expect(r.words?.[0]?.phones?.[1]).toMatchObject({
      text: 'ɪ', score: 60, judge: false, calibration: 'e',
      prominence: 0.4, stressRef: true, stressDetect: false,
      startMs: 150, endMs: 210,
    })
  })

  it('缺字段时不崩：数字兜底为 0', () => {
    const r = parseYoudaoResponse({ errorCode: '0' })
    expect(r.total).toBe(0)
    expect(r.words).toEqual([])
  })
})
