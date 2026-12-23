import { describe, expect, it } from 'vitest'

import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE } from './constants/index'
import {
  checkValidity,
  diagnose,
  formatScore,
  invalidMessageOf,
  SCORE_BLEND,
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
type Syll = { score: number; err?: number }
const w = (score: number, dp?: 'omission' | 'mispronunciation' | 'insertion' | 'repetition', sylls?: Syll[]) => ({
  score,
  ...(dp ? { dp } : {}),
  ...(sylls ? { sylls } : {}),
})
const same = (score: number, n: number) => Array.from({ length: n }, () => w(score, undefined, [{ score }]))

describe('scoreSentence —— v9：基础分 5/40/55，总分 80/20，并以基础×完整度封顶', () => {
  it('没有词 → null（调用方退回引擎总分，不要给 0 分）', () => {
    expect(sentenceScore([])).toBeNull()
  })

  it('⭐ 权重：standard 55 / accuracy 5 / fluency 40，和为 1；混合 80/20', () => {
    expect(SCORE_WEIGHTS.standard).toBe(0.55)
    expect(SCORE_WEIGHTS.accuracy).toBe(0.05)
    expect(SCORE_WEIGHTS.fluency).toBe(0.4)
    expect(SCORE_WEIGHTS.standard + SCORE_WEIGHTS.accuracy + SCORE_WEIGHTS.fluency).toBeCloseTo(1, 8)
    expect(SCORE_BLEND).toEqual({ base: 0.8, wordMean: 0.2 })
  })

  it('⭐⭐ 最终分 = min(0.80×基础分 + 0.20×词均, 基础分×(完整度/100))', () => {
    const r = scoreSentence([w(90, undefined, [{ score: 90 }]), w(80, undefined, [{ score: 80 }]), w(70, undefined, [{ score: 70 }])], {
      standard: 66, accuracy: 88, fluency: 77, integrity: 95, syllableMean: 10, pitch: 10,
    })
    // 基础分 = .05×88 + .40×77 + .55×66 = 71.5；词均 80
    // 候选 = .80×71.5 + .20×80 = 73.2；完整度上限 = 71.5×.95 = 67.925 → min
    expect(r?.score).toBeCloseTo(67.925, 5)
    expect(r?.standard).toBe(66)
    expect(r?.accuracy).toBe(88)
    expect(r?.fluency).toBe(77)
    expect(r?.wordMean).toBe(80)
    expect(r?.vocabulary).toBe(80)
    expect(r?.completeness).toBe(95)
    expect(r?.version).toBe('v9')
  })

  it('⭐⭐ 词均 = 讯飞原始 word.score 累加 ÷ 词数；不再用 sylls 的分数/err 重算', () => {
    const words = [
      w(90, undefined, [{ score: 1, err: 1 }]),
      w(60, undefined, [{ score: 100, err: 0 }]),
      w(0, 'omission'),
      w(30),
    ]
    const r = scoreSentence(words, { standard: 100, accuracy: 100, fluency: 100, integrity: 100 })
    expect(r?.wordMean).toBeCloseTo((90 + 60 + 0 + 30) / 4, 5) // 词均 45
    expect(r?.score).toBeCloseTo(0.8 * 100 + 0.2 * 45, 5) // 89
  })

  it('⭐ 词分就是讯飞 word.total_score：word.dp 也不自行改分、sylls 也不参与', () => {
    const words = [w(88, 'omission', [{ score: 12, err: 1 }]), w(77)]
    const r = scoreSentence(words, { standard: 100, accuracy: 100, fluency: 100 })
    expect(r?.wordMean).toBe(82.5)
  })

  it('没有音节明细也照常用 word.score（mock / 旧引擎不受影响）', () => {
    const r = scoreSentence([w(77)], { standard: 80, accuracy: 70, fluency: 90 })
    expect(r?.wordMean).toBe(77)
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

  it('⭐ weakness / wordCorrect 按原始词分（只做诊断/排序，不参与加权）', () => {
    const words = [...Array.from({ length: 4 }, () => w(100)), w(20)]
    const r = scoreSentence(words, { accuracy: 100, fluency: 100, standard: 100 })
    expect(r?.weakness).toBe(20)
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
 * v8：完整度不再拦人，只在总分里以 `基础分×完整度/100` 的上限参与。
 */
describe('checkValidity —— v8：完整度不再是门槛', () => {
  it('⭐ 原始完整度 <90 不再 INCOMPLETE_READING（低完整度只压高分，不出局）', () => {
    const words = [...same(90, 2), ...Array.from({ length: 6 }, () => w(0))]
    expect(checkValidity(words, { integrity: 57.1 })).toBeNull()
  })

  it('⭐ 89.9 / 90 边界都通过', () => {
    const words = [...same(90, 5), ...Array.from({ length: 2 }, () => w(0))]
    expect(checkValidity(words, { integrity: 89.9 })).toBeNull()
    expect(checkValidity(words, { integrity: 90 })).toBeNull()
  })

  it('⭐ 90–99 仍通过（完整度不再当门槛）', () => {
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

describe('checkValidity —— v8：讯飞词级 / 音节报错不再是有效性门槛', () => {
  it('word.dp / 音节 err / 音节低分 / 低完整度都不拦，有词级结果就通过', () => {
    const words = [
      w(100, 'omission', [{ score: 20, err: 1 }]),
      w(60, 'mispronunciation', [{ score: 10, err: 2048 }]),
      w(40),
    ]
    expect(checkValidity(words, { integrity: 20 })).toBeNull()
  })

  it('只有空词级数据仍 CONTENT_MISMATCH', () => {
    expect(checkValidity([], { integrity: 100 })).toBe('CONTENT_MISMATCH')
  })
})

describe('invalidMessageOf —— 旧码 / 内容码文案', () => {
  it('旧 PRONUNCIATION_ERROR / INCOMPLETE_READING 仍可给通用话术', () => {
    expect(invalidMessageOf('PRONUNCIATION_ERROR')).toContain('读错或漏读')
    expect(invalidMessageOf('INCOMPLETE_READING')).toContain('不够完整')
    expect(invalidMessageOf('CONTENT_MISMATCH')).toContain('没听清')
    expect(invalidMessageOf('READING_MISMATCH')).toContain('部分单词没读对')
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

describe('scoreSentence v9 —— 完整度作总分上限', () => {
  it('低完整度不拦，只把总分压到 基础分×(完整度/100)', () => {
    const r = scoreSentence(same(100, 7), { standard: 100, accuracy: 100, fluency: 100, integrity: 50 })
    // 候选 = .8×100 + .2×100 = 100；完整度上限 = 100×.50 = 50
    expect(r?.score).toBe(50)
    expect(checkValidity(same(100, 7), { integrity: 50 })).toBeNull()
  })

  it('完整度上限高于候选分时不生效', () => {
    const r = scoreSentence([w(80), w(80)], { standard: 80, accuracy: 80, fluency: 80, integrity: 100 })
    expect(r?.score).toBe(80)
  })

  it('基础/词均不同：上限只乘基础分，不把词均那 20% 放大', () => {
    const r = scoreSentence([w(100), w(100)], { standard: 80, accuracy: 80, fluency: 80, integrity: 75 })
    // base 80, wordMean 100：候选 .8×80+.2×100=84；上限 80×.75=60
    expect(r?.score).toBe(60)
  })
})
