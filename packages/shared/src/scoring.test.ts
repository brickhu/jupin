import { describe, expect, it } from 'vitest'

import { WORD_GREEN_LINE, WORD_PERFECT_LINE, WORD_RED_LINE } from './constants/index'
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

describe('scoreSentence —— 发音 0.6 / 流利 0.2 / 词汇 0.2 × 完整度', () => {
  it('没有词 → null（调用方退回引擎总分，不要给 0 分）', () => {
    expect(sentenceScore([])).toBeNull()
  })

  it('⭐ 发音/流利取引擎；词汇取词分均值；完整度取覆盖率', () => {
    const r = scoreSentence([w(90), w(80), w(70)], { accuracy: 88, fluency: 77, standard: 66, integrity: 55 })
    expect(r?.accuracy).toBe(88)
    expect(r?.fluency).toBe(77)
    expect(r?.vocabulary).toBe(80)
    // 3 个词都读到了（没有 omission），完整度是 100，不看 integrity 55
    expect(r?.completeness).toBe(100)
  })

  it('⭐ 权重：发音 60 / 流利 20 / 词汇 20，和为 1；完整度是乘数', () => {
    expect(SCORE_WEIGHTS.accuracy).toBe(0.6)
    expect(SCORE_WEIGHTS.fluency).toBe(0.2)
    expect(SCORE_WEIGHTS.vocabulary).toBe(0.2)
    expect(SCORE_WEIGHTS.accuracy + SCORE_WEIGHTS.fluency + SCORE_WEIGHTS.vocabulary).toBeCloseTo(1, 8)
    expect('completeness' in SCORE_WEIGHTS).toBe(false)
  })

  it('⭐ 加权算例：60×发音 + 20×流利 + 20×词汇，再乘完整度', () => {
    const r = scoreSentence(same(50, 5), { accuracy: 100, fluency: 50, integrity: 100 })
    // 0.6×100 + 0.2×50 + 0.2×50 = 60 + 10 + 10 = 80；5 个词全读到 ⇒ ×1
    expect(r?.score).toBe(80)
  })

  it('⭐⭐ 词级分布通过「词汇」进入总分', () => {
    const dims = { accuracy: 80, fluency: 80, integrity: 100 }
    const flat = scoreSentence(same(80, 10), dims)
    const spiky = scoreSentence([...same(95, 9), w(20)], dims)
    // 词汇 80 vs 87.5，差 7.5 × 0.2 = 1.5
    expect(spiky?.score).toBeGreaterThan(flat?.score ?? 0)
    expect((spiky?.score ?? 0) - (flat?.score ?? 0)).toBeCloseTo(1.5, 5)
  })

  it('⭐⭐ 少读一个词：完整度当乘数，直接打折', () => {
    const r = scoreSentence(
      [w(90), w(90), w(90), w(0, 'omission')],
      { accuracy: 90, fluency: 90, referenceWordCount: 4 },
    )
    // 词均 = (90×3 + 0) / 4 = 67.5 → base = 85.5；3/4 读到 ⇒ 完整度 75
    expect(r?.completeness).toBe(75)
    expect(r?.score).toBeCloseTo(64.125, 5)
  })

  it('⭐ referenceWordCount=0 / 缺失时退回 words.length，不能除成 1', () => {
    const r = scoreSentence(same(80, 4), { referenceWordCount: 0 })
    expect(r?.vocabulary).toBe(80)
    expect(r?.completeness).toBe(100)
  })

  it('拿不到引擎分时用词级分兜底（不崩、不给 0）', () => {
    const r = scoreSentence(same(90, 11), {})
    expect(r?.score).toBeGreaterThan(80)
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
    const r = scoreSentence(same(50, 5), { accuracy: 50, fluency: 50, standard: 50, integrity: 50 })
    for (const k of ['weakness', 'accuracy', 'fluency', 'vocabulary', 'completeness'] as const) {
      expect(r?.[k]).toBeGreaterThanOrEqual(0)
      expect(r?.[k]).toBeLessThanOrEqual(100)
    }
    expect(r?.score).toBe(50)
  })
})

/**
 * ⭐⭐ 有效性判定 —— 判「这次算不算一次朗读」，在**打分之前**。
 * 实测依据：中英混读（完整 57.1 / 读准 25）在旧口径下拿了 49 分，
 * 这类必须不出分（见 docs/design/speaking-assessment.md §4.1）。
 */
describe('checkValidity —— 内容不符就不出分', () => {
  it('⭐⭐ 完整低 + 读准低 ⇒ 内容不符', () => {
    const words = [...same(90, 2), ...Array.from({ length: 6 }, () => w(0))]
    expect(checkValidity(words, { integrity: 57.1 })).toBe('CONTENT_MISMATCH')
  })

  it('⚠️ 只完整低、读得准 ⇒ 不判（口音重的人会被误识别成漏读）', () => {
    const words = [...same(90, 6), ...Array.from({ length: 2 }, () => w(0))]
    expect(checkValidity(words, { integrity: 70 })).toBeNull()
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
 * ⚠️ 这些断言锁的是**四档颜色**：绿=完美，无色=合格，黄=部分音错，红=完全没发准。
 */
describe('wordLevel —— 逐词四档颜色', () => {
  it('≥ 95 且没有错音 → 绿色 perfect', () => {
    expect(wordLevel(WORD_PERFECT_LINE)).toBe('perfect')
    expect(wordLevel(WORD_PERFECT_LINE + 0.1)).toBe('perfect')
    expect(wordLevel(100)).toBe('perfect')
  })

  it('85–94.99 且没有错音 → 无色 ok', () => {
    expect(wordLevel(WORD_GREEN_LINE)).toBe('ok')
    expect(wordLevel(WORD_GREEN_LINE + 0.1)).toBe('ok')
    expect(wordLevel(WORD_PERFECT_LINE - 0.1)).toBe('ok')
  })

  it('60–84.99 且没有错音 → 黄色 partial', () => {
    expect(wordLevel(WORD_GREEN_LINE - 0.1)).toBe('partial')
    expect(wordLevel(WORD_RED_LINE)).toBe('partial')
    expect(wordLevel(70.45788)).toBe('partial')
  })

  it('低于 60 / 明显错音 → 红色 bad', () => {
    expect(wordLevel(WORD_RED_LINE - 0.1)).toBe('bad')
    expect(wordLevel(0)).toBe('bad')
    expect(wordLevel(Number.NaN)).toBe('bad')
  })

  it('⭐ dp：漏读红；替换/增读/回读是黄（分数再高也不算读对）', () => {
    expect(wordLevel(100, 'omission')).toBe('bad')
    expect(wordLevel(99, 'mispronunciation')).toBe('partial')
    expect(wordLevel(100, 'normal')).toBe('perfect')
    expect(wordLevel(100, undefined)).toBe('perfect')
  })

  it('⭐ 部分音素错 → 黄；大部分音素错 → 红', () => {
    expect(wordLevel(90, undefined, ['a'], 4)).toBe('partial')
    expect(wordLevel(90, undefined, ['a', 'b'], 4)).toBe('partial')
    expect(wordLevel(90, undefined, ['a', 'b', 'c'], 4)).toBe('bad')
  })

  it('⚠️ 比的是原始分：94.96 显示成 95.0 也不算完美', () => {
    expect(formatScore(94.96)).toBe('95.0')
    expect(wordLevel(94.96)).toBe('ok')
  })
})

