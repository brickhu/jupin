import { describe, expect, it } from 'vitest'

import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE } from './constants/index'
import {
  checkValidity,
  correctedSyllableScore,
  correctedWordScore,
  diagnose,
  formatScore,
  phoneQualityOf,
  SCORE_BLEND,
  SCORE_WEIGHTS,
  scoreSentence,
  sentenceScore,
  speechGaps,
  syllableQualityFactor,
  wordLevel,
} from './scoring'

/**
 * ⚠️ 这里的每一条都是**产品口径**，不是数值精度：
 *    写错了不会报错，只会让所有人的分悄悄变一个样，而排行全靠它。
 */
type Phone = { gwpp?: number; dp?: number }
type Syll = { score: number; err?: number; phones?: Phone[] }
const w = (score: number, dp?: 'omission' | 'mispronunciation' | 'insertion' | 'repetition', sylls?: Syll[]) => ({
  score,
  ...(dp ? { dp } : {}),
  ...(sylls ? { sylls } : {}),
})
const same = (score: number, n: number) => Array.from({ length: n }, () => w(score, undefined, [{ score }]))

describe('scoreSentence —— v6：基础分 10/30/60 + 修正词均 60/40，音素质量修音节', () => {
  it('没有词 → null（调用方退回引擎总分，不要给 0 分）', () => {
    expect(sentenceScore([])).toBeNull()
  })

  it('⭐ 权重：standard 60 / accuracy 10 / fluency 30，和为 1；混合 60/40', () => {
    expect(SCORE_WEIGHTS.standard).toBe(0.6)
    expect(SCORE_WEIGHTS.accuracy).toBe(0.1)
    expect(SCORE_WEIGHTS.fluency).toBe(0.3)
    expect(SCORE_WEIGHTS.standard + SCORE_WEIGHTS.accuracy + SCORE_WEIGHTS.fluency).toBeCloseTo(1, 8)
    expect(SCORE_BLEND).toEqual({ base: 0.6, wordMean: 0.4 })
  })

  it('⭐⭐ 最终分 = 0.6×基础分 + 0.4×修正词均；完整度/pitch/音节均不再扣分', () => {
    const r = scoreSentence([w(90, undefined, [{ score: 90 }]), w(80, undefined, [{ score: 80 }]), w(70, undefined, [{ score: 70 }])], {
      standard: 66, accuracy: 88, fluency: 77, integrity: 95, syllableMean: 10, pitch: 10,
    })
    // 基础分 = .1×88 + .3×77 + .6×66 = 71.5；词均 80
    // 最终 = .6×71.5 + .4×80 = 74.9
    expect(r?.score).toBeCloseTo(74.9, 5)
    expect(r?.standard).toBe(66)
    expect(r?.accuracy).toBe(88)
    expect(r?.fluency).toBe(77)
    expect(r?.wordMean).toBe(80)
    expect(r?.vocabulary).toBe(80)
    expect(r?.completeness).toBe(95)
    expect(r?.version).toBe('v6')
  })

  it('⭐ 词分：serr=0 用 syll_score；serr≠0 按本音节音素质量系数折 syll_score', () => {
    const words = [
      w(100, undefined, [{ score: 80, err: 0, phones: [{ gwpp: -8 }] }]), // serr=0 ⇒ 80
      w(100, undefined, [
        { score: 100, err: 1, phones: [{ gwpp: -5 }, { gwpp: -5 }] }, // 系数 .5 ⇒ 50
        { score: 100, err: 2048, phones: [{ gwpp: 0 }] }, // serr 非零也走音素：系数 1 ⇒ 100
      ]),
    ]
    expect(correctedWordScore(words[0]!)).toBe(80)
    expect(correctedWordScore(words[1]!)).toBe(75) // (50 + 100) / 2
    const r = scoreSentence(words, { standard: 100, accuracy: 100, fluency: 100, integrity: 100 })
    expect(r?.wordMean).toBeCloseTo((80 + 75) / 2, 5)
    expect(r?.score).toBeCloseTo(0.6 * 100 + 0.4 * 77.5, 2)
  })

  it('⭐ phoneQualityOf：gwpp 0→1、-2.5→.75、-5→.5、≤-10→0；dp≠0 直接 0', () => {
    expect(phoneQualityOf({ gwpp: 0, dp: 0 })).toBe(1)
    expect(phoneQualityOf({ gwpp: -2.5, dp: 0 })).toBe(0.75)
    expect(phoneQualityOf({ gwpp: -5, dp: 0 })).toBe(0.5)
    expect(phoneQualityOf({ gwpp: -10, dp: 0 })).toBe(0)
    expect(phoneQualityOf({ gwpp: -12, dp: 0 })).toBe(0)
    for (const dp of [16, 32, 64, 128]) expect(phoneQualityOf({ gwpp: 0, dp })).toBe(0)
    expect(phoneQualityOf({ dp: 0 })).toBe(0)
  })

  it('⭐⭐ 音节修正：60 分、3 音素（gwpp 0 / 0 / -10）→ 音素质量 1/1/0 平均 2/3 → 40', () => {
    const syll = { score: 60, err: 1, phones: [{ gwpp: 0, dp: 0 }, { gwpp: 0, dp: 0 }, { gwpp: -10, dp: 0 }] }
    expect(syllableQualityFactor(syll)).toBeCloseTo(2 / 3, 8)
    expect(correctedSyllableScore(syll)).toBeCloseTo(40, 8)
  })

  it('⭐ serr_msg 非零全部一套：1 / 2048 / 2049 都按音素质量；缺失音素才退回 0', () => {
    const phones = [{ gwpp: -5, dp: 0 }, { gwpp: -5, dp: 0 }] // 系数 .5
    for (const err of [1, 2048, 2049, 99]) {
      expect(correctedSyllableScore({ score: 80, err, phones })).toBe(40)
    }
    expect(correctedSyllableScore({ score: 80, err: 1 })).toBe(0)
    expect(correctedSyllableScore({ score: 80, err: 0 })).toBe(80)
  })

  it('⭐ 某音素 dp≠0 ⇒ 该音素质量 0；例如 3 音素中一个漏读，平均 (1 + .8 + 0)/3', () => {
    const phones = [{ gwpp: 0, dp: 0 }, { gwpp: -2, dp: 0 }, { gwpp: 0, dp: 16 }]
    expect(syllableQualityFactor({ score: 0, err: 1, phones })).toBeCloseTo((1 + 0.8 + 0) / 3, 8)
    expect(correctedSyllableScore({ score: 60, err: 1, phones })).toBeCloseTo(36, 8)
    // 整音节全漏读：全部音素质量 0
    expect(correctedSyllableScore({ score: 60, err: 1, phones: [{ gwpp: 0, dp: 16 }, { gwpp: 0, dp: 16 }] })).toBe(0)
  })

  it('⭐ word.dp_message != normal → 该词 0 分（哪怕音节分好看）', () => {
    for (const dp of ['omission', 'insertion', 'repetition', 'mispronunciation'] as const) {
      expect(correctedWordScore(w(100, dp, [{ score: 100 }]))).toBe(0)
    }
  })

  it('缺音节明细（mock / 旧引擎）退回原词分 —— 不能当全错', () => {
    expect(correctedWordScore(w(77))).toBe(77)
  })

  it('⭐ 旧诊断字段 syllableMean 仍从 sylls 现算；缺维度时用词均兜底', () => {
    const words = [
      w(100, undefined, [{ score: 80 }, { score: 100 }]),
      w(100, undefined, [{ score: 100 }]),
    ]
    const r = scoreSentence(words, { standard: 100, accuracy: 100, fluency: 100, integrity: 100, pitch: 60 })
    expect(r?.syllableMean).toBe(93.3)
    expect(r?.pitch).toBe(60)
    const fallback = scoreSentence(same(90, 11), {})
    expect(fallback?.standard).toBe(90)
    expect(fallback?.score).toBeCloseTo(90, 5)
  })

  it('⭐ weakness / wordCorrect 也按修正后词分（只做诊断/排序，不参与加权）', () => {
    const words = [
      ...Array.from({ length: 4 }, () => w(100, undefined, [{ score: 100 }])),
      w(100, undefined, [{ score: 80, err: 1 }]),
    ]
    const r = scoreSentence(words, { accuracy: 100, fluency: 100, standard: 100 })
    expect(r?.weakness).toBe(0)
    expect(r?.wordCorrect).toBeCloseTo(80, 5)
  })

  it('⭐ 原始总分保留 5 位小数，展示仍是一位小数', () => {
    for (const v of [0, 1, 33.3, 66.6, 99.9, 100]) {
      const r = scoreSentence(same(v, 7), {})
      const score = r?.score as number
      expect(score).toBeGreaterThanOrEqual(0)
      expect(score).toBeLessThanOrEqual(100)
      expect(Math.round(score * 100000)).toBeCloseTo(score * 100000, 5)
      expect(formatScore(score)).toMatch(/^\d+\.\d$/)
    }
  })

  it('分项都在 0–100 之间（展示用）', () => {
    const r = scoreSentence(same(50, 5), {
      accuracy: 50, fluency: 50, standard: 50, integrity: 50,
      syllableMean: 50, pitch: 50,
    })
    for (const k of [
      'standard', 'accuracy', 'fluency', 'wordMean', 'syllableMean', 'pitch', 'completeness',
      'weakness', 'vocabulary', 'wordCorrect',
    ] as const) {
      expect(r?.[k]).toBeGreaterThanOrEqual(0)
      expect(r?.[k]).toBeLessThanOrEqual(100)
    }
  })
})

/**
 * ⭐⭐ 有效性判定 —— 判「这次算不算一次朗读」，在**打分之前**。
 * 实测依据：中英混读（完整 57.1 / 读准 25）在旧口径下拿了 49 分，
 * 这类必须不出分（见 docs/design/speaking-assessment.md §4.1）。
 */
describe('checkValidity —— 原始完整度 <90 不出分', () => {
  it('⭐ 原始完整度 <90 ⇒ INCOMPLETE_READING', () => {
    const words = [...same(90, 2), ...Array.from({ length: 6 }, () => w(0))]
    expect(checkValidity(words, { integrity: 57.1 })).toBe('INCOMPLETE_READING')
  })

  it('⭐ 90 是边界：89.9 不出分，90 通过', () => {
    const words = [...same(90, 5), ...Array.from({ length: 2 }, () => w(0))]
    expect(checkValidity(words, { integrity: 89.9 })).toBe('INCOMPLETE_READING')
    expect(checkValidity(words, { integrity: 90 })).toBeNull()
  })

  it('⭐ 90–99 仍通过（原始 integrity 直接做门槛）', () => {
    expect(checkValidity(same(90, 7), { integrity: 90.1 })).toBeNull()
    expect(checkValidity(same(90, 7), { integrity: 99 })).toBeNull()
  })

  it('⚠️ 只读准低、读全了 ⇒ 不判（读得差但确实在读）', () => {
    expect(checkValidity(Array.from({ length: 10 }, () => w(40)), { integrity: 100 })).toBeNull()
  })

  it('没有词级数据 ⇒ 内容不符（拿不到证据就不出分）', () => {
    expect(checkValidity([], { integrity: 100 })).toBe('CONTENT_MISMATCH')
  })

  it('正常朗读 ⇒ 通过', () => {
    expect(checkValidity(same(92, 11), { integrity: 100 })).toBeNull()
  })
})

/** ⭐ 诊断必须挂证据：哪个词、哪个音、多少毫秒 */
describe('diagnose —— 规则生成的诊断', () => {
  const word = (text: string, score: number, extra: Record<string, unknown> = {}) => ({
    word: text,
    score,
    ...extra,
  })

  it('漏读 → 第一条，并列出词名', () => {
    const d = diagnose([word('the', 100), word('days', 0, { dp: 'omission' }), word('count', 0, { dp: 'omission' })], {})
    expect(d[0]?.code).toBe('OMISSION')
    expect(d[0]?.title).toContain('2')
    expect(d[0]?.evidence).toContain('days')
  })

  it('读成了别的词 → WRONG_WORD，证据带分数', () => {
    const d = diagnose([word('predict', 70, { dp: 'mispronunciation' })], {})
    expect(d[0]?.code).toBe('WRONG_WORD')
    expect(d[0]?.evidence).toContain('predict')
  })

  it('最差的词 < 60 → 单独一条，带读不准的音', () => {
    const d = diagnose([word('the', 92), word('thought', 42, { badPhones: ['th'] })], {}, { vocabulary: 90, accuracy: 90 })
    const hit = d.find((x) => x.code === 'WORST_WORD')
    expect(hit?.evidence).toContain('42')
    expect(hit?.evidence).toContain('/th/')
  })

  it('⭐ 分数还行但有音不准的词 → 也要报（78 分的 the 也可能是 /ə/ 不对）', () => {
    const d = diagnose(
      [word('predict', 77.8, { badPhones: ['ih'] }), word('the', 78.3, { badPhones: ['ax'] })],
      {},
      { vocabulary: 95, accuracy: 100 },
    )
    const hit = d.find((x) => x.code === 'BAD_PHONE')
    expect(hit?.evidence).toContain('predict')
    expect(hit?.evidence).toContain('/ih/')
  })

  it('长停顿 → 说清「在哪个词后面」', () => {
    const d = diagnose(
      [
        { word: 'way', score: 90, endMs: 1000 },
        { word: 'to', score: 90, startMs: 1401, endMs: 1500 },
      ],
      { longestGapMs: 401 },
      { vocabulary: 90, accuracy: 90 },
    )
    const hit = d.find((x) => x.code === 'LONG_GAP')
    expect(hit?.title).toContain('way')
  })

  it('最多 3 条', () => {
    const d = diagnose(
      [word('a', 40), word('b', 0, { dp: 'omission' }), word('c', 0, { dp: 'omission' }), word('d', 70, { dp: 'mispronunciation' })],
      {},
      { vocabulary: 40, accuracy: 40 },
    )
    expect(d.length).toBeLessThanOrEqual(3)
  })
})

describe('speechGaps —— 词间停顿（引擎不给，自己算）', () => {
  it('正常连读没有长停顿', () => {
    const g = speechGaps([
      { startMs: 0, endMs: 300 },
      { startMs: 320, endMs: 600 },
      { startMs: 620, endMs: 900 },
    ])
    expect(g.longGapCount).toBe(0)
    expect(g.longestGapMs).toBe(20)
  })

  it('超过 400ms 记一次长停顿', () => {
    const g = speechGaps([
      { startMs: 0, endMs: 300 },
      { startMs: 900, endMs: 1200 },
    ])
    expect(g.longGapCount).toBe(1)
    expect(g.longestGapMs).toBe(600)
  })

  it('重叠/乱序的时间戳不会算出负数停顿', () => {
    const g = speechGaps([
      { startMs: 500, endMs: 800 },
      { startMs: 600, endMs: 900 },
    ])
    expect(g.longGapCount).toBe(0)
    expect(g.longestGapMs).toBe(0)
  })
})

/**
 * 逐词上色的判据 —— 结果屏和「我的挑战」列表共用这一个函数。
 *
 * ⚠️ 这些断言锁的是**产品口径**：绿 = 算分时数的那个绿词，
 *    红 = 引擎判定的读错 / 漏读。写错了不会报错，只会让两处界面开始不一致。
 */
/**
 * ⚠️ 这些断言锁的是**四档颜色**：红 <40 / 黄 40–60 / 无色 60–85 / 绿 85–100。
 */
describe('wordLevel —— 逐词四档颜色', () => {
  it('红色：低于 40', () => {
    expect(wordLevel(WORD_RED_LINE - 0.01)).toBe('bad')
    expect(wordLevel(0)).toBe('bad')
    expect(wordLevel(Number.NaN)).toBe('bad')
  })

  it('黄色：40–59.99', () => {
    expect(wordLevel(WORD_RED_LINE)).toBe('partial')
    expect(wordLevel(51)).toBe('partial')
    expect(wordLevel(WORD_YELLOW_LINE - 0.01)).toBe('partial')
  })

  it('无色：60–84.99', () => {
    expect(wordLevel(WORD_YELLOW_LINE)).toBe('ok')
    expect(wordLevel(70.45788)).toBe('ok')
    expect(wordLevel(WORD_GREEN_LINE - 0.01)).toBe('ok')
  })

  it('绿色：85–100', () => {
    expect(wordLevel(WORD_GREEN_LINE)).toBe('perfect')
    expect(wordLevel(95)).toBe('perfect')
    expect(wordLevel(100)).toBe('perfect')
  })

  it('⚠️ 比的是原始分：84.96 显示成 85.0 也不算绿', () => {
    expect(formatScore(84.96)).toBe('85.0')
    expect(wordLevel(84.96)).toBe('ok')
  })
})
