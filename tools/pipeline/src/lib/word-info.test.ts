import { describe, expect, it } from 'vitest'

import { plainWordsOf, type ArticleReading } from '@jushuo/shared'

import { buildWordInfo } from './word-info'

const TEXT = 'I survived so much privately and I’m grateful.'
const reading: ArticleReading = {
  chunks: [
    {
      text: 'I survived so much privately',
      meaning: '主干：我一个人挺过了这么多事',
      stress: ['survived', 'much', 'privately'],
      weak: [],
      sound: [{ type: 'unreleased', between: ['survived', 'so'], say: '只挡不爆破', note: '/d/ 遇 /s/' }],
    },
    {
      text: 'and I’m grateful.',
      meaning: '并列分句：我心里感激',
      stress: ['grateful'],
      weak: [{ text: 'and', say: '/ən/' }],
      sound: [{ type: 'link', between: ['and', 'I’m'], say: 'a-naim', note: '/n/ 拼上 /aɪ/' }],
    },
  ],
}

describe('buildWordInfo —— 新句 links 从 reading 派生', () => {
  it('词表仍是 words.length 个 token；links 长度 words-1；块边界为空', () => {
    const info = buildWordInfo({ text: TEXT, reading })
    expect(info.words).toHaveLength(plainWordsOf(TEXT).length)
    expect(info.links).toHaveLength(info.words.length - 1)
    expect(info.links[1]).toContain('survived‿so')
    expect(info.links[4]).toBe('') // privately | and 是意群边界（停顿）
    expect(info.links[5]).toContain('and‿I’m')
  })

  it('不传 reading 才退回旧音素规则（只为存量旧句保留）', () => {
    const legacy = buildWordInfo({ text: TEXT })
    expect(legacy.links).toHaveLength(plainWordsOf(TEXT).length - 1)
    // 旧规则会在 privately | and 写“两个元音相接…”，新结构必须为空 —— 证明两套确实不同源
    expect(legacy.links[4]).not.toBe('')
  })

  it('新词表固化发音音节数（不等于拼写分拍）；未知词不编造', () => {
    const info = buildWordInfo({ text: 'interesting thesaurus zzunknownword' })
    const [interesting, thesaurus, unknown] = info.words
    expect(interesting?.pronunciationSyllableCount).toBe(3)
    expect(interesting?.syllables?.length).toBe(4)
    expect(thesaurus?.pronunciationSyllableCount).toBeGreaterThanOrEqual(2)
    expect(unknown?.pronunciationSyllableCount).toBeUndefined()
  })
})
