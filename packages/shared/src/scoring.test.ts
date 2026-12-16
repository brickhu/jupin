import { describe, expect, it } from 'vitest'

import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE } from './constants/index'
import {
  checkValidity,
  diagnose,
  formatScore,
  SCORE_WEIGHTS,
  scoreSentence,
  sentenceScore,
  speechGaps,
  wordLevel,
} from './scoring'

/**
 * ⚠️ 这里的每一条都是**产品口径**，不是数值精度：
 *    写错了不会报错，只会让所有人的分悄悄变一个样，而排行全靠它。
 */
const w = (score: number, dp?: 'omission' | 'mispronunciation' | 'insertion' | 'repetition') => ({ score, ...(dp ? { dp } : {}) })
const same = (score: number, n: number) => Array.from({ length: n }, () => w(score))

describe('scoreSentence —— 地道 50 / 准确 25 / 流利 25 + 四项缺口扣分', () => {
  it('没有词 → null（调用方退回引擎总分，不要给 0 分）', () => {
    expect(sentenceScore([])).toBeNull()
  })

  it('⭐ 权重：地道 50 / 准确 25 / 流利 25，和为 1', () => {
    expect(SCORE_WEIGHTS.standard).toBe(0.5)
    expect(SCORE_WEIGHTS.accuracy).toBe(0.25)
    expect(SCORE_WEIGHTS.fluency).toBe(0.25)
    expect(SCORE_WEIGHTS.standard + SCORE_WEIGHTS.accuracy + SCORE_WEIGHTS.fluency).toBeCloseTo(1, 8)
  })

  it('⭐⭐ 四项扣减都是「100−分」的缺口，分数越高扣得越少', () => {
    const r = scoreSentence([w(90), w(80), w(70)], {
      standard: 66, accuracy: 88, fluency: 77, integrity: 90,
      syllableMean: 90, pitch: 80,
    })
    // 0.5×66 + 0.25×88 + 0.25×77 = 74.25
    // 0.02×20 + 0.01×10 + 0.01×20 + (100−90) = 10.7
    expect(r?.score).toBeCloseTo(63.55, 5)
    expect(r?.standard).toBe(66)
    expect(r?.accuracy).toBe(88)
    expect(r?.fluency).toBe(77)
    expect(r?.wordMean).toBe(80)
    expect(r?.syllableMean).toBe(90)
    expect(r?.pitch).toBe(80)
    expect(r?.completeness).toBe(90)
    expect(r?.vocabulary).toBe(80) // 旧字段别名
    expect(r?.version).toBe('v4')
  })

  it('⭐ 完整度 >99 按 100（99.x 的浮点尾巴不扣）', () => {
    const r = scoreSentence(same(80, 5), {
      standard: 80, accuracy: 80, fluency: 80, integrity: 99.1,
      syllableMean: 100, pitch: 100,
    })
    expect(r?.completeness).toBe(100)
    // 80 − 0.02×20 − 0 = 79.6
    expect(r?.score).toBeCloseTo(79.6, 5)
  })

  it('⭐ 音节均从 words[].sylls 现算；缺 syllableMean / pitch 时不按 0 分扣', () => {
    const words = [
      { score: 100, sylls: [{ score: 80 }, { score: 100 }] },
      { score: 100, sylls: [{ score: 100 }] },
    ]
    const r = scoreSentence(words, { standard: 100, accuracy: 100, fluency: 100, integrity: 100 })
    expect(r?.syllableMean).toBe(93.3)
    expect(r?.pitch).toBe(100)
  })

  it('⭐⭐ 词级分布通过「词均」进入扣分（0.02，不再是 0.2 权重）', () => {
    const dims = { standard: 80, accuracy: 80, fluency: 80, integrity: 100, syllableMean: 100, pitch: 100 }
    const flat = scoreSentence(same(80, 10), dims)
    const spiky = scoreSentence([...same(95, 9), w(20)], dims)
    // 词均 80 vs 87.5；扣减差 0.02×7.5 = 0.15
    expect((spiky?.score ?? 0) - (flat?.score ?? 0)).toBeCloseTo(0.15, 5)
  })

  it('⭐⭐ 少读一个词：完整度 75 ⇒ 扣 25 分，而不是乘数', () => {
    const r = scoreSentence(
      [w(90), w(90), w(90), w(0, 'omission')],
      { standard: 90, accuracy: 90, fluency: 90, referenceWordCount: 4 },
    )
    // 词均 67.5 ⇒ 扣 0.65；完整度 75 ⇒ 扣 25；90 − 0.65 − 25 = 64.35
    expect(r?.completeness).toBe(75)
    expect(r?.score).toBeCloseTo(64.35, 5)
  })

  it('⭐ referenceWordCount=0 / 缺失时退回 words.length，不能除成 1', () => {
    const r = scoreSentence(same(80, 4), { referenceWordCount: 0 })
    expect(r?.wordMean).toBe(80)
    expect(r?.completeness).toBe(100)
  })

  it('拿不到引擎分时用词级分兜底（不崩、不给 0）', () => {
    const r = scoreSentence(same(90, 11), {})
    expect(r?.standard).toBe(90)
    expect(r?.score).toBeCloseTo(89.8, 5)
  })

  it('⭐ weakness = 最差的那个词；wordCorrect = 绿词率（只做诊断/排序）', () => {
    const r = scoreSentence([...same(90, 10), w(20)], { accuracy: 90, fluency: 90 })
    expect(r?.weakness).toBe(20)
    expect(r?.wordCorrect).toBeCloseTo((10 / 11) * 100, 0)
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
describe('checkValidity —— 完整度 <85 不出分', () => {
  it('⭐ 完整度 <85 ⇒ INCOMPLETE_READING', () => {
    const words = [...same(90, 2), ...Array.from({ length: 6 }, () => w(0))]
    expect(checkValidity(words, { integrity: 57.1 })).toBe('INCOMPLETE_READING')
  })

  it('⭐ 85 是边界：84.9 不出分，85 通过', () => {
    const words = [...same(90, 5), ...Array.from({ length: 2 }, () => w(0))]
    expect(checkValidity(words, { integrity: 84.9 })).toBe('INCOMPLETE_READING')
    expect(checkValidity(words, { integrity: 85 })).toBeNull()
  })

  it('⭐ 85–99 仍通过（由服务端做漏读修复）', () => {
    expect(checkValidity(same(90, 7), { integrity: 96.3 })).toBeNull()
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

