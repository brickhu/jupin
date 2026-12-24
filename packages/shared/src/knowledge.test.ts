import { describe, expect, it } from 'vitest'

import { plainWordsOf } from './tokenize'
import {
  deriveLinks,
  isArticleAdvice,
  isArticleKnowledge,
  normalizeArticleAdvice,
  normalizeArticleKnowledge,
  normalizeArticleTips,
  readingForLinks,
  validateArticleKnowledge,
  type ArticleKnowledge,
} from './knowledge'

const TEXT = 'I survived so much privately and I’m grateful.'

function sample(): ArticleKnowledge {
  return {
    schemaVersion: 1,
    grammar: {
      clauses: [
        {
          text: 'I survived so much privately',
          pattern: 'SVO',
          connector: null,
          parts: [
            { role: 'S', text: 'I', keyword: 'I', note: '主语，说话人自己' },
            { role: 'V', text: 'survived', keyword: 'survived', note: '谓语，挺过、熬过' },
            { role: 'O', text: 'so much', keyword: 'much', note: '宾语，指这么多事' },
          ],
          modifiers: [{ role: 'ADV', text: 'privately', modifies: 'survived', note: '独自、不为人知地' }],
        },
        {
          text: 'I’m grateful.',
          pattern: 'SVC',
          connector: 'and',
          parts: [
            { role: 'S', text: 'I', keyword: 'I', note: '主语' },
            { role: 'V', text: '’m', keyword: '’m', note: 'am 的缩写，系动词' },
            { role: 'C', text: 'grateful', keyword: 'grateful', note: '形容词作表语' },
          ],
          modifiers: [],
        },
      ],
    },
    reading: {
      chunks: [
        {
          text: 'I survived so much privately',
          meaning: '主干：我一个人挺过了这么多事',
          stress: ['survived', 'much', 'privately'],
          weak: [],
          sound: [
            {
              type: 'unreleased',
              between: ['survived', 'so'],
              say: '只挡不爆破',
              note: '/d/ 遇 /s/',
            },
          ],
        },
        {
          text: 'and I’m grateful.',
          meaning: '并列分句：我心里感激',
          stress: ['grateful'],
          weak: [{ text: 'and', say: '/ən/' }],
          sound: [
            {
              type: 'link',
              between: ['and', 'I’m'],
              say: 'a-naim',
              note: '/n/ 拼上 /aɪ/',
            },
          ],
        },
      ],
    },
    lexis: [
      {
        kind: 'phrase',
        text: 'survive so much',
        inSentence: 'survived so much',
        meaning: '挺过了这么多事',
        usage: 'survive 后直接接经历；so much 作宾语',
        pattern: 'survive sth',
      },
    ],
  }
}

const wordsOf = (text: string) => plainWordsOf(text).map((text) => ({ text }))

describe('normalizeArticleKnowledge —— 只收干净形状，不发明内容', () => {
  it('完整结构原样保留；旧 tips 数组走旧规则', () => {
    expect(normalizeArticleKnowledge(sample())).toEqual(sample())
    expect(isArticleKnowledge(sample())).toBe(true)
    expect(normalizeArticleTips([{ kind: 'reading', text: ' x ', extra: 1 }])).toEqual([
      { kind: 'reading', text: 'x' },
    ])
    expect(normalizeArticleTips({ nope: true })).toEqual({
      schemaVersion: 1,
      grammar: { clauses: [] },
      reading: { chunks: [] },
      lexis: [],
    })
  })

  it('非法枚举 / 空文本的条目丢掉，其余字段保留', () => {
    const bad = sample()
    bad.grammar.clauses[0]!.pattern = 'SVOX' as never
    bad.reading.chunks[0]!.sound[0]!.type = 'magic' as never
    bad.lexis.push({ kind: 'word' as never, text: '', inSentence: 'x', meaning: 'x', usage: 'x', pattern: null })
    const out = normalizeArticleKnowledge(bad)
    expect(out.grammar.clauses.map((c) => c.pattern)).toEqual(['SVC'])
    expect(out.reading.chunks[0]!.sound).toEqual([])
    expect(out.lexis).toHaveLength(1)
  })
})

describe('ArticleAdvice —— 三字段自然语言建议（新句口径）', () => {
  it('grammar / reading / lexis 三段文字原样保留（只 trim）', () => {
    const advice = { grammar: ' 句型骨架建议 ', reading: ' 朗读意群建议 ', lexis: ' 重点词汇建议 ' }
    expect(isArticleAdvice(advice)).toBe(true)
    expect(normalizeArticleTips(advice)).toEqual({
      grammar: '句型骨架建议',
      reading: '朗读意群建议',
      lexis: '重点词汇建议',
    })
    expect(normalizeArticleAdvice({ grammar: 'g' })).toEqual({ grammar: 'g', reading: '', lexis: '' })
  })

  it('新建议不再带结构化音变：links 派生为全空', () => {
    const advice = normalizeArticleAdvice({ grammar: 'g', reading: 'r', lexis: 'l' })
    expect(readingForLinks(advice)).toEqual({ chunks: [] })
    expect(deriveLinks(readingForLinks(advice)!, wordsOf(TEXT))).toEqual(
      Array.from({ length: plainWordsOf(TEXT).length - 1 }, () => ''),
    )
    expect(readingForLinks([{ kind: 'reading', text: '旧' }])).toBeUndefined()
  })
})

describe('validateArticleKnowledge —— 锚点 / 拼回 / 块内约束', () => {
  it('真实句样例通过；words 用来确认相邻词', () => {
    expect(validateArticleKnowledge(sample(), TEXT, wordsOf(TEXT))).toEqual([])
  })

  it('意群按空格拼回必须等于正文；缺 grammar/reading 也算错', () => {
    const k = sample()
    k.reading.chunks[1]!.text = 'and I’m grateful'
    expect(validateArticleKnowledge(k, TEXT).join('\n')).toContain('拼回去')
    expect(validateArticleKnowledge({ ...k, grammar: { clauses: [] } }, TEXT).join('\n')).toContain('clauses 为空')
  })

  it('sound 必须落在同一意群内相邻的两个词上', () => {
    const cross = sample()
    cross.reading.chunks[0]!.sound.push({
      type: 'link',
      between: ['privately', 'and'],
      say: 'x',
      note: '',
    })
    expect(validateArticleKnowledge(cross, TEXT, wordsOf(TEXT)).join('\n')).toContain('不是本块内相邻的两个词')

    const sameBoundary = sample()
    sameBoundary.reading.chunks[0]!.sound.push({
      type: 'unreleased',
      between: ['survived', 'so'],
      say: 'x',
      note: '',
    })
    expect(validateArticleKnowledge(sameBoundary, TEXT, wordsOf(TEXT)).join('\n')).toContain('同一词界')
  })

  it('重读与弱读不能落在同一个词；lexis.inSentence 必须逐字出现', () => {
    const conflict = sample()
    conflict.reading.chunks[1]!.stress.push('and')
    conflict.lexis[0]!.inSentence = 'survive so much'
    const errors = validateArticleKnowledge(conflict, TEXT, wordsOf(TEXT)).join('\n')
    expect(errors).toContain('不能同时重读')
    expect(errors).toContain('inSentence')
  })
})

describe('deriveLinks —— links 只从 reading 派生', () => {
  it('块内有 sound 才有文案；块边界必为空；长度 = words-1', () => {
    const links = deriveLinks(sample().reading, wordsOf(TEXT))
    expect(links).toHaveLength(plainWordsOf(TEXT).length - 1)
    expect(links[1]).toContain('survived‿so')
    expect(links[4]).toBe('') // privately | and：是两个意群的边界（停顿）
    expect(links[5]).toContain('and‿I’m')
    expect(links.filter((x) => x !== '')).toHaveLength(2)
  })

  it('词数对不上时不猜，给与 words 对齐的全空 links', () => {
    const links = deriveLinks(sample().reading, wordsOf('too short.'))
    expect(links).toEqual([''])
  })
})
