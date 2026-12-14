import { describe, expect, it } from 'vitest'

import {
  VOCAB_OPTION_COUNT,
  VOCAB_REVIEW_REWARD_MAX,
  capVocabRewardByDaily,
  cleanVocabWord,
  nextVocabDueAt,
  pickVocabOptions,
  planVocabReward,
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

describe('nextVocabDueAt —— 新词次日才进待复习', () => {
  it('中午加入 → 次日北京时间 00:00', () => {
    // 北京时间 2026-12-14 13:00 = UTC 05:00
    expect(nextVocabDueAt(new Date('2026-12-14T05:00:00Z')).toISOString()).toBe(
      '2026-12-14T16:00:00.000Z',
    )
  })
  it('晚上 23:30 加入 → 也是次日 00:00（再过 30 分钟）', () => {
    expect(nextVocabDueAt(new Date('2026-12-14T15:30:00Z')).toISOString()).toBe(
      '2026-12-14T16:00:00.000Z',
    )
  })
  it('日凌晨 00:30 加入 → 次日 00:00（不是今天）', () => {
    expect(nextVocabDueAt(new Date('2026-12-13T16:30:00Z')).toISOString()).toBe(
      '2026-12-14T16:00:00.000Z',
    )
  })
})

describe('planVocabReward —— 一场复习按正确率，单场上限 100', () => {
  it('全对 → 100（单场上限）', () => {
    expect(planVocabReward({ correctWords: 20, totalWords: 20 })).toEqual({ earned: 100 })
    expect(planVocabReward({ correctWords: 100, totalWords: 100 })).toEqual({ earned: 100 })
  })

  it('100 × 正确率，向下取整', () => {
    expect(planVocabReward({ correctWords: 1, totalWords: 4 }).earned).toBe(25)
    expect(planVocabReward({ correctWords: 3, totalWords: 4 }).earned).toBe(75)
    expect(planVocabReward({ correctWords: 2, totalWords: 3 }).earned).toBe(66)
    expect(planVocabReward({ correctWords: 1, totalWords: 3 }).earned).toBe(33)
    expect(planVocabReward({ correctWords: 10, totalWords: 20 }).earned).toBe(50)
  })

  it('全错 / 0 题 → 0', () => {
    expect(planVocabReward({ correctWords: 0, totalWords: 20 }).earned).toBe(0)
    expect(planVocabReward({ correctWords: 0, totalWords: 0 }).earned).toBe(0)
  })

  it('正确数超过总数按总数封顶（不产生 >100）', () => {
    expect(planVocabReward({ correctWords: 99, totalWords: 4 }).earned).toBe(100)
  })

  it('脏数据不产生负数', () => {
    expect(planVocabReward({ correctWords: -3, totalWords: 4 }).earned).toBe(0)
    expect(planVocabReward({ correctWords: 3, totalWords: -1 }).earned).toBe(0)
  })
})

describe('capVocabRewardByDaily —— 当天累计封顶 100', () => {
  it('今天还没拿 → 按本场金额', () => {
    expect(capVocabRewardByDaily(75, 0)).toBe(75)
  })
  it('今天已经拿 75 → 本场最多 25', () => {
    expect(capVocabRewardByDaily(100, 75)).toBe(25)
    expect(capVocabRewardByDaily(25, 75)).toBe(25)
  })
  it('今天满 100 → 后续场 0', () => {
    expect(capVocabRewardByDaily(100, 100)).toBe(0)
    expect(capVocabRewardByDaily(50, 120)).toBe(0)
  })
  it('不会超过单场 100 / 不产生负数', () => {
    expect(capVocabRewardByDaily(200, 0)).toBe(100)
    expect(capVocabRewardByDaily(-5, 0)).toBe(0)
    expect(capVocabRewardByDaily(80, -10)).toBe(80)
  })
})
