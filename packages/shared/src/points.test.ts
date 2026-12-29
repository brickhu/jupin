import { describe, expect, it } from 'vitest'
import type { ArticleWordItem, WordScore } from './types'

import { readingPointsOf, readingPointsOfWords, vocabReviewPointsOf } from './points'

function scored(
  word: string,
  score: number,
  opts: { dp?: WordScore['dp']; syllables?: number } = {},
): WordScore {
  const n = opts.syllables ?? 0
  return {
    word,
    score,
    dp: opts.dp ?? 'normal',
    startMs: 0,
    endMs: 0,
    ...(n > 0
      ? {
          sylls: Array.from({ length: n }, () => ({ text: 'syl', score: 80, accent: 0, err: 0 })),
        }
      : {}),
  }
}

function word(text: string, syllables?: string[]): ArticleWordItem {
  return { text, stress: 0, ...(syllables ? { syllables } : {}) }
}

describe('积分 · 朗读确认（prd §7.6a，用户 2026-12-29 定）', () => {
  it('⭐ 纯算术：Σ 单词得分/10 × 音节数，最后整句取整一次', () => {
    expect(readingPointsOfWords([{ score: 80, syllableCount: 2 }])).toEqual({
      earned: 16,
      wordCount: 1,
      syllableCount: 2,
    })
    // 6.5 + 6.5 = 13；逐词取整会变成 7 + 7 = 14（不允许）
    expect(
      readingPointsOfWords([
        { score: 65, syllableCount: 1 },
        { score: 65, syllableCount: 1 },
      ]),
    ).toEqual({ earned: 13, wordCount: 2, syllableCount: 2 })
  })

  it('⭐ 逐词分按原句词位对齐：引擎多读词忽略、漏读不计、后面的词不错位', () => {
    const r = readingPointsOf({
      score: 60,
      refText: 'the cat sat',
      wordScores: [
        scored('the', 80, { syllables: 1 }),
        scored('uh', 95, { dp: 'insertion', syllables: 1 }),
        scored('cat', 0, { dp: 'omission', syllables: 1 }),
        scored('sat', 70, { syllables: 1 }),
      ],
    })
    expect(r).toEqual({ earned: 15, wordCount: 2, syllableCount: 2 })
  })

  it('⭐ 音节数优先用引擎的发音音节（sylls.length），缺失才退回内容词表的拼写分拍', () => {
    // interesting：内容词表 4 个拼写分拍、实际发音 3 音节
    const article = [word('interesting', ['in', 'ter', 'est', 'ing'])]
    expect(
      readingPointsOf({
        score: 90,
        refText: 'interesting',
        articleWords: article,
        wordScores: [scored('interesting', 90, { syllables: 3 })],
      }),
    ).toEqual({ earned: 27, wordCount: 1, syllableCount: 3 })

    // 没 sylls（mock / 其他引擎）：退回拼写分拍 4，再没词表则按 1
    expect(
      readingPointsOf({
        score: 90,
        refText: 'interesting',
        articleWords: article,
        wordScores: [scored('interesting', 80)],
      }),
    ).toEqual({ earned: 32, wordCount: 1, syllableCount: 4 })
    expect(
      readingPointsOf({
        score: 90,
        refText: 'interesting',
        wordScores: [scored('interesting', 80)],
      }),
    ).toEqual({ earned: 8, wordCount: 1, syllableCount: 1 })
  })

  it('⭐ 有逐词分但全部漏读 / 对不上 = 0（不退回句子分兜底）', () => {
    expect(
      readingPointsOf({
        score: 85,
        refText: 'the cat',
        wordScores: [scored('the', 0, { dp: 'omission' }), scored('cat', 0, { dp: 'omission' })],
      }),
    ).toEqual({ earned: 0, wordCount: 0, syllableCount: 0 })
  })

  it('⭐ 没有逐词分（老数据 / 引擎没给词表）：按原句词的音节数 × 句子得分/10 兜底', () => {
    const r = readingPointsOf({
      score: 80,
      refText: 'the cat',
      articleWords: [word('the', ['the']), word('cat', ['cat'])],
      wordScores: null,
    })
    expect(r).toEqual({ earned: 16, wordCount: 2, syllableCount: 2 })
  })

  it('⭐ 每一次确认都给：同样的分不因新句 / 重读 / 破前高而不同；0 分 = 0', () => {
    const base = { refText: 'the', articleWords: [word('the', ['the'])], wordScores: [scored('the', 77, { syllables: 1 })] }
    expect(readingPointsOf({ ...base, score: 77 }).earned).toBe(8)
    expect(
      readingPointsOf({ ...base, score: 0, wordScores: [scored('the', 0, { syllables: 1 })] }).earned,
    ).toBe(0)
  })

  it('⭐ 分数夹到 0–100、音节数非正或脏值跳过；每个词位都计入（含重复词）', () => {
    expect(readingPointsOfWords([{ score: 999, syllableCount: 2 }]).earned).toBe(20)
    expect(readingPointsOfWords([{ score: -5, syllableCount: 2 }]).earned).toBe(0)
    expect(readingPointsOfWords([{ score: 90, syllableCount: 0 }])).toEqual({
      earned: 0,
      wordCount: 0,
      syllableCount: 0,
    })
    expect(
      readingPointsOf({
        score: 80,
        refText: 'the cat the',
        articleWords: [word('the', ['the']), word('cat', ['cat']), word('the', ['the'])],
      }),
    ).toEqual({ earned: 24, wordCount: 3, syllableCount: 3 })
  })
})

describe('积分 · 背单词复习（prd §7.12）', () => {
  it('⭐ 每个答对的词 2 分、答错 0：10 词对 7 → 14 分', () => {
    expect(vocabReviewPointsOf({ correctWords: 7 })).toBe(14)
  })

  it('⭐ 不按正确率打折、不设上限：1 词对 1 → 2 分；100 词全对 → 200 分', () => {
    expect(vocabReviewPointsOf({ correctWords: 1 })).toBe(2)
    expect(vocabReviewPointsOf({ correctWords: 100 })).toBe(200)
    expect(vocabReviewPointsOf({ correctWords: 0 })).toBe(0)
    expect(vocabReviewPointsOf({ correctWords: -3 })).toBe(0)
  })
})
