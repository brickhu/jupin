import { describe, expect, it } from 'vitest'

import {
  VOCAB_OPTION_COUNT,
  VOCAB_REWARD_DAILY_WORDS,
  VOCAB_REWARD_PER_WORD,
  cleanVocabWord,
  pickVocabOptions,
  reviewRewardOf,
} from './vocab'

describe('cleanVocabWord —— 词形清洗', () => {
  it('去掉标点、压成小写', () => {
    expect(cleanVocabWord('Count.')).toBe('count')
    expect(cleanVocabWord('“Opportunity”')).toBe('opportunity')
    expect(cleanVocabWord("don't")).toBe("don't")
    expect(cleanVocabWord('well-known')).toBe('well-known')
  })

  it('只剩标点 / 空白 → 空串', () => {
    expect(cleanVocabWord('...')).toBe('')
    expect(cleanVocabWord('   ')).toBe('')
    expect(cleanVocabWord(undefined as unknown as string)).toBe('')
  })

  it('不归并屈折形（用户看到哪个形就存哪个形）', () => {
    expect(cleanVocabWord('seashells')).toBe('seashells')
  })
})

describe('pickVocabOptions —— 4 选 1 的选项', () => {
  const pool = [
    { word: 'resilient', meaning: '有韧性的' },
    { word: 'capacity', meaning: '容量' },
    { word: 'delivery', meaning: '投递' },
    { word: 'abandon', meaning: '放弃' },
    { word: 'brief', meaning: '简短的' },
    /** 同义词：不能和 opportunity 同场 */
    { word: 'chance', meaning: 'n. 机会' },
    /** 同一个词的屈折形：不能同场 */
    { word: 'opportunities', meaning: '机会的复数' },
    /** 完全重复的答案 */
    { word: 'opportunity', meaning: '机会' },
  ]

  it('永远包含正确答案，且不重复', () => {
    const options = pickVocabOptions('opportunity', 'n. 机会，机遇', pool, VOCAB_OPTION_COUNT)
    expect(options).toContain('opportunity')
    expect(new Set(options).size).toBe(options.length)
    expect(options).toHaveLength(VOCAB_OPTION_COUNT)
  })

  it('同义词与屈折形被排掉（不然一张卡有两个正确答案）', () => {
    const options = pickVocabOptions('opportunity', 'n. 机会，机遇', pool, VOCAB_OPTION_COUNT)
    expect(options).not.toContain('chance')
    expect(options).not.toContain('opportunities')
  })

  it('优先长度接近 + 首字母不同的词', () => {
    const options = pickVocabOptions('opportunity', 'n. 机会，机遇', pool, VOCAB_OPTION_COUNT)
    const distractors = options.filter((w) => w !== 'opportunity')
    // brief(5) 与 opportunity(11) 长度差 6；near 池子够时不该被选进来
    expect(distractors).not.toContain('brief')
    for (const d of distractors) expect(d[0]).not.toBe('o')
  })

  it('池子不够时少给选项，不硬造、不重复', () => {
    const options = pickVocabOptions('opportunity', 'n. 机会', [{ word: 'apple' }], VOCAB_OPTION_COUNT)
    expect(options).toEqual(expect.arrayContaining(['opportunity', 'apple']))
    expect(options).toHaveLength(2)
  })

  it('空答案 → 空数组', () => {
    expect(pickVocabOptions('', '机会', pool)).toEqual([])
  })

  it('随机数可注入（同一个种子结果一致，便于排查）', () => {
    const seq = () => 0.42
    const a = pickVocabOptions('opportunity', 'n. 机会', pool, 4, seq)
    const b = pickVocabOptions('opportunity', 'n. 机会', pool, 4, seq)
    expect(a).toEqual(b)
  })
})

describe('reviewRewardOf —— 复习饼干的三道门槛', () => {
  it('到期 + 答对 → 每个词 2 🍪', () => {
    expect(reviewRewardOf({ due: true, correct: true, rewardedWordsToday: 0 })).toBe(
      VOCAB_REWARD_PER_WORD,
    )
  })

  it('没到期 / 答错 → 0（提前复习不给饼干）', () => {
    expect(reviewRewardOf({ due: false, correct: true, rewardedWordsToday: 0 })).toBe(0)
    expect(reviewRewardOf({ due: true, correct: false, rewardedWordsToday: 0 })).toBe(0)
  })

  it('今日到 20 个词就封顶', () => {
    expect(reviewRewardOf({ due: true, correct: true, rewardedWordsToday: 19 })).toBe(2)
    expect(
      reviewRewardOf({
        due: true,
        correct: true,
        rewardedWordsToday: VOCAB_REWARD_DAILY_WORDS,
      }),
    ).toBe(0)
    expect(
      reviewRewardOf({
        due: true,
        correct: true,
        rewardedWordsToday: VOCAB_REWARD_DAILY_WORDS + 5,
      }),
    ).toBe(0)
  })
})
