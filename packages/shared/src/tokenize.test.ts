import { describe, expect, it } from 'vitest'
import { plainWordsOf, splitWordBlock, splitWordBlocks, splitWordPunctuation, wordCountOf } from './tokenize'

/**
 * ⚠️ 这条测试守的是**下标契约**，不是「切词好不好看」：
 *    下标错位在两个方向上都很难发现（点词播放静默退化 / 听到相邻词），
 *    所以规则本身必须被钉住 —— 改它等于改所有内容的对齐口径。
 */
describe('plainWordsOf —— 切词规则的唯一定义', () => {
  it('按空白切，连续空白只算一个分隔', () => {
    expect(plainWordsOf('a  b\tc\nd')).toEqual(['a', 'b', 'c', 'd'])
  })

  it('**标点跟着它前面的词**（不能顺手去掉）', () => {
    expect(plainWordsOf("Don't count the days, make the days count.")).toEqual([
      "Don't", 'count', 'the', 'days,', 'make', 'the', 'days', 'count.',
    ])
  })

  it('首尾空白与空串都不产出 token', () => {
    expect(plainWordsOf('   ')).toEqual([])
    expect(plainWordsOf('')).toEqual([])
  })

  it('不改大小写、不做词形还原', () => {
    expect(plainWordsOf('The the THE')).toEqual(['The', 'the', 'THE'])
  })

  it('中文/混排不会被拆开（它只按空白切）', () => {
    expect(plainWordsOf('hello 世界 world')).toEqual(['hello', '世界', 'world'])
  })
})

/**
 * ⭐ 展示层拆标点（不改 plainWordsOf 的含标点 token 契约）。
 *    sentence 与分享卡共用这一份，避免「分享卡拆了、sentence 没拆」的口径漂移。
 */
describe('splitWordPunctuation —— 词块展示时把标点摘出去', () => {
  it('词尾 / 词首标点分到 trail / lead，词本身不带标点', () => {
    expect(splitWordPunctuation('grateful.')).toEqual({ lead: '', word: 'grateful', trail: '.' })
    expect(splitWordPunctuation('"Hello,"')).toEqual({ lead: '"', word: 'Hello', trail: ',"' })
    expect(splitWordPunctuation('(word)')).toEqual({ lead: '(', word: 'word', trail: ')' })
  })

  it('词内撇号 / 连字符留在 word（不把 I’m 或 mother-in-law 拆开）', () => {
    expect(splitWordPunctuation('I’m')).toEqual({ lead: '', word: 'I’m', trail: '' })
    expect(splitWordPunctuation("don't,")).toEqual({ lead: '', word: "don't", trail: ',' })
    expect(splitWordPunctuation('mother-in-law')).toEqual({ lead: '', word: 'mother-in-law', trail: '' })
  })

  it('纯标点 token 整段进 lead、word 为空（不铺背景）', () => {
    expect(splitWordPunctuation('—')).toEqual({ lead: '—', word: '', trail: '' })
    expect(splitWordPunctuation('...')).toEqual({ lead: '...', word: '', trail: '' })
  })
})

describe('splitWordBlock —— 词块展示拆分的唯一入口（sentence / 分享卡共用）', () => {
  it('token 字符串与已拆好的 lead/word/trail 都归一成同一结果（幂等）', () => {
    const once = splitWordBlock('grateful.')
    expect(once).toEqual({ lead: '', word: 'grateful', trail: '.' })
    expect(splitWordBlock(once)).toEqual(once)
    expect(splitWordBlock({ lead: '"', word: 'Hello.', trail: '!' })).toEqual({
      lead: '"',
      word: 'Hello',
      trail: '.!',
    })
  })

  it('纯标点 token ⇒ 整段进 lead，word 为空（无背景 + 50% 透明的标点容器）', () => {
    expect(splitWordBlock('—')).toEqual({ lead: '—', word: '', trail: '' })
  })
})

describe('splitWordBlocks —— 词内 dash 的展示兜底拆分', () => {
  it('gracefully—and / gracefully-and 都拆成两个可点词块', () => {
    expect(splitWordBlocks('gracefully—and')).toEqual([
      { lead: '', word: 'gracefully', trail: '' },
      { lead: '', word: 'and', trail: '' },
    ])
    expect(splitWordBlocks('"gracefully-and,"')).toEqual([
      { lead: '"', word: 'gracefully', trail: '' },
      { lead: '', word: 'and', trail: ',"' },
    ])
  })

  it('没有词内 dash 时与 splitWordBlock 一致', () => {
    expect(splitWordBlocks('grateful.')).toEqual([splitWordBlock('grateful.')])
    expect(splitWordBlocks({ lead: '"', word: 'Hello.', trail: '!' })).toEqual([
      splitWordBlock({ lead: '"', word: 'Hello.', trail: '!' }),
    ])
  })
})

/**
 * ⭐ 单词数 —— 评分参考词数的兜底（2026-12-27 起不参与饼干金额）。
 *    ⚠️ 它必须走 `plainWordsOf`（同一套切词），否则同一句在"朗读对齐"和"参考词数"两处
 *    会数出不同的词数。
 */
describe('wordCountOf —— 正文有多少个单词', () => {
  it('常规句子：只数含字母的 token', () => {
    expect(wordCountOf('Simplicity is the ultimate sophistication.')).toBe(5)
    expect(wordCountOf('Don\'t count the days, make the days count.')).toBe(8)
  })

  it('⚠️ 纯标点 / 数字不算单词（否则 "—" 会被当成一个词）', () => {
    expect(wordCountOf('Wait — what?')).toBe(2)
    expect(wordCountOf('2024 was a year.')).toBe(3)
    expect(wordCountOf('   ...   ')).toBe(0)
    expect(wordCountOf('')).toBe(0)
  })

  it('⚠️ 与切词同一口径：标点跟着前面的词，不会被拆成两个', () => {
    expect(wordCountOf('a,b')).toBe(1)
  })
})
