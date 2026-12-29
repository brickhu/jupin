import { describe, expect, it } from 'vitest'

import {
  VOCAB_OPTION_COUNT,
  cleanVocabWord,
  pickVocabOptions,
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

describe('pickVocabOptions —— 4 选 1 的近形错拼选项', () => {
  const pool = [
    { word: 'factor', meaning: '因素' },
    { word: 'difficulty', meaning: '困难' },
    { word: 'capacity', meaning: '容量' },
    { word: 'delivery', meaning: '投递' },
    { word: 'abandon', meaning: '放弃' },
  ]

  const hamming = (a: string, b: string): number => {
    if (a.length !== b.length) return Number.POSITIVE_INFINITY
    let n = 0
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n += 1
    return n
  }

  it('永远包含正确答案、4 个不重复，且不再从词库挑 factor 这类无关真词', () => {
    const answer = 'difficulty'
    const options = pickVocabOptions(answer, 'n. 困难', pool, VOCAB_OPTION_COUNT)
    expect(options).toContain(answer)
    expect(options).toHaveLength(VOCAB_OPTION_COUNT)
    expect(new Set(options).size).toBe(options.length)
    for (const word of pool) if (word.word !== answer) expect(options).not.toContain(word.word)
  })

  it('其他选项都是正确词的近形错拼：同长度、保留首字母、只改 1–2 个字母', () => {
    const answer = 'difficulty'
    const options = pickVocabOptions(answer, 'n. 困难', pool, VOCAB_OPTION_COUNT, () => 0.42)
    const distractors = options.filter((w) => w !== answer)
    expect(distractors).toHaveLength(3)
    for (const d of distractors) {
      expect(d).toHaveLength(answer.length)
      expect(d[0]).toBe(answer[0])
      expect([1, 2]).toContain(hamming(d, answer))
    }
  })

  it('短词与单字母词也能生成同长度近形选项（不因词短退回无关词）', () => {
    const two = pickVocabOptions('go', 'v. 去', [{ word: 'do' }], 4, () => 0.42)
    expect(two).toContain('go')
    expect(two).toHaveLength(4)
    for (const d of two.filter((w) => w !== 'go')) {
      expect(d).toHaveLength(2)
      expect(hamming(d, 'go')).toBe(1)
    }
    const one = pickVocabOptions('a', 'art. 一个', [], 4, () => 0.42)
    expect(one).toContain('a')
    expect(one).toHaveLength(4)
    for (const d of one.filter((w) => w !== 'a')) expect(d).toHaveLength(1)
  })

  it('避开候选池里已有的真实单词（不制造第二个正确选项）', () => {
    const answer = 'difficulty'
    const fakePool = ['factor', 'difficulcy', 'dificulty', 'difficuliy', 'delivery']
    const options = pickVocabOptions(
      answer,
      'n. 困难',
      fakePool.map((word) => ({ word })),
      4,
      () => 0.42,
    )
    for (const w of fakePool) if (w !== answer) expect(options).not.toContain(w)
  })

  it('空答案 → 空数组；随机数可注入（同一序列结果一致）', () => {
    expect(pickVocabOptions('', '机会', pool)).toEqual([])
    const seq = () => 0.42
    expect(pickVocabOptions('difficulty', 'n. 困难', pool, 4, seq)).toEqual(
      pickVocabOptions('difficulty', 'n. 困难', pool, 4, seq),
    )
  })
})
