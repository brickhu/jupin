import { describe, expect, it } from 'vitest'

import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE } from './constants/index'
import {
  checkValidity,
  SYLLABLE_ERROR_MEAN_MIN,
  diagnose,
  formatScore,
  invalidMessageOf,
  pronunciationErrorSummary,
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

describe('scoreSentence —— v8：基础分 10/30/60，总分 65/35，完整度作上限', () => {
  it('没有词 → null（调用方退回引擎总分，不要给 0 分）', () => {
    expect(sentenceScore([])).toBeNull()
  })

  it('⭐ 权重：standard 60 / accuracy 10 / fluency 30，和为 1；混合 65/35', () => {
    expect(SCORE_WEIGHTS.standard).toBe(0.6)
    expect(SCORE_WEIGHTS.accuracy).toBe(0.1)
    expect(SCORE_WEIGHTS.fluency).toBe(0.3)
    expect(SCORE_WEIGHTS.standard + SCORE_WEIGHTS.accuracy + SCORE_WEIGHTS.fluency).toBeCloseTo(1, 8)
    expect(SCORE_BLEND).toEqual({ base: 0.65, wordMean: 0.35 })
  })

  it('⭐⭐ 最终分 = min(0.65×基础分 + 0.35×词均, 基础分×完整度/100)', () => {
    const r = scoreSentence([w(90, undefined, [{ score: 90 }]), w(80, undefined, [{ score: 80 }]), w(70, undefined, [{ score: 70 }])], {
      standard: 66, accuracy: 88, fluency: 77, integrity: 95, syllableMean: 10, pitch: 10,
    })
    // 基础分 = .1×88 + .3×77 + .6×66 = 71.5；词均 80
    // 候选 = .65×71.5 + .35×80 = 74.475；完整度上限 = 71.5×.95 = 67.925 → min
    expect(r?.score).toBeCloseTo(67.925, 5)
    expect(r?.standard).toBe(66)
    expect(r?.accuracy).toBe(88)
    expect(r?.fluency).toBe(77)
    expect(r?.wordMean).toBe(80)
    expect(r?.vocabulary).toBe(80)
    expect(r?.completeness).toBe(95)
    expect(r?.version).toBe('v8')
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
    expect(r?.score).toBeCloseTo(0.65 * 100 + 0.35 * 45, 5) // 80.75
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

describe('checkValidity —— 2026-12-23 强门槛：词级报错拒收，音节报错但 syll_score >60 放过', () => {
  it('任意 word.dp != normal（漏读 / 增读 / 回读 / 替换）⇒ PRONUNCIATION_ERROR', () => {
    for (const dp of ['omission', 'insertion', 'repetition', 'mispronunciation'] as const) {
      expect(checkValidity([...same(95, 3), w(100, dp, [{ score: 100, err: 0 }])], { integrity: 100 })).toBe(
        'PRONUNCIATION_ERROR',
      )
    }
  })

  it('⭐ 词内 serr_msg != 0 时看词内音节均分：<40 拒收，≥40（含 40）放过', () => {
    expect(SYLLABLE_ERROR_MEAN_MIN).toBe(40)
    const withWordSylls = (scores: [number, number?][]) =>
      [...same(95, 3), w(100, undefined, scores.map(([score, err]) => ({ score, err: err ?? 0 })))]
    // 一个音节 30 分很差，但同词另一个音节 60 ⇒ 均分 45 放过
    expect(checkValidity(withWordSylls([[30, 1], [60, 0]]), { integrity: 100 })).toBeNull()
    // 均分正好 40 放过
    expect(checkValidity(withWordSylls([[40, 1], [40, 0]]), { integrity: 100 })).toBeNull()
    // 均分 39.5 < 40 拒收
    expect(checkValidity(withWordSylls([[39, 1], [40, 0]]), { integrity: 100 })).toBe('PRONUNCIATION_ERROR')
    // err 2048 走同一套；没有 serr（即使分低）不进这条门槛
    expect(checkValidity(withWordSylls([[20, 2048], [20, 0]]), { integrity: 100 })).toBe('PRONUNCIATION_ERROR')
    expect(checkValidity(withWordSylls([[20, 0], [20, 0]]), { integrity: 100 })).toBeNull()
  })

  it('全部 normal / err=0 才通过；err 缺失按 0 处理', () => {
    expect(checkValidity([...same(95, 3), w(100, undefined, [{ score: 100, err: 0 }])], { integrity: 100 })).toBeNull()
    expect(checkValidity(same(95, 4), { integrity: 100 })).toBeNull()
  })

  it('报错优先于低分：词级 omission 仍然不管分数直接拒收', () => {
    const words = [w(100, 'omission'), w(100, undefined, [{ score: 100, err: 1 }]), w(50)]
    expect(checkValidity(words, { integrity: 100 })).toBe('PRONUNCIATION_ERROR')
  })
})

describe('invalidMessageOf —— 弹窗用的具体原因', () => {
  it('PRONUNCIATION_ERROR 带出违例词 / 音节', () => {
    expect(invalidMessageOf('PRONUNCIATION_ERROR', [{ word: 'prolonged', dp: 'omission' }])).toBe(
      '这次没有通过：漏读：prolonged。修正后再来挑战',
    )
  })
  it('INCOMPLETE_READING（旧码）给通用话术；READING_MISMATCH 给单独标题对应文案', () => {
    expect(invalidMessageOf('INCOMPLETE_READING', [], { integrity: 57.12 })).toContain('不够完整')
    expect(invalidMessageOf('CONTENT_MISMATCH')).toContain('没听清')
    expect(invalidMessageOf('READING_MISMATCH')).toContain('部分单词没读对')
  })
})

describe('pronunciationErrorSummary —— 弹窗里的具体报错', () => {
  it('列漏读 / 增读等词级原因；同组去重并封顶', () => {
    const words = [
      { word: 'prolonged', dp: 'omission' as const, sylls: [{ score: 0, err: 0 }] },
      { word: 'uncertainty', dp: 'omission' as const },
      { word: 'the', dp: 'insertion' as const },
      { word: 'the', dp: 'insertion' as const },
    ]
    expect(pronunciationErrorSummary(words)).toBe('漏读：prolonged、uncertainty；增读：the')
  })

  it('只列真正拦下的词（含 serr 且词内音节均分<40）；均分≥40 的放过项不进摘要', () => {
    const low = { word: 'sophistication', sylls: [
      { text: 's ih', score: 52, err: 1 },
      { text: 'f ih', score: 20, err: 1 },
      { text: 'sh ax n', score: 30, err: 0 },
    ] }
    const ok = { word: 'ultimate', sylls: [
      { text: 'ah l', score: 30, err: 1 },
      { text: 'm ax t', score: 60, err: 0 },
    ] }
    expect(pronunciationErrorSummary([low, ok])).toBe('问题音节：sophistication（音节均分 34，s ih、f ih）')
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

describe('scoreSentence v8 —— 完整度只作上限', () => {
  it('低完整度不拦，只把总分压到 基础分×完整度/100', () => {
    const r = scoreSentence(same(100, 7), { standard: 100, accuracy: 100, fluency: 100, integrity: 50 })
    expect(r?.score).toBe(50)
    expect(checkValidity(same(100, 7), { integrity: 50 })).toBeNull()
  })

  it('完整度上限高于候选分时不生效', () => {
    const r = scoreSentence([w(80), w(80)], { standard: 80, accuracy: 80, fluency: 80, integrity: 100 })
    expect(r?.score).toBe(80)
  })
})
