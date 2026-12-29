import { describe, expect, it } from 'vitest'
import { lexicalWordsOf, expandLexicalToken, normalizeLexicalWord } from './lexical-words'
import { plainWordsOf } from './tokenize'
import { wordStatKeyOf } from './word-align'
import { wordCountOf } from './tokenize'

const words = (text: string) => lexicalWordsOf(text).map((x) => x.word)

describe('lexicalWordsOf —— 英语缩写展开为语法词', () => {
  it("it's → it + is，I'm → i + am；保留 tokenIndex", () => {
    expect(lexicalWordsOf("It's fine. I'm ready.")).toEqual([
      { tokenIndex: 0, word: 'it' },
      { tokenIndex: 0, word: 'is' },
      { tokenIndex: 1, word: 'fine' },
      { tokenIndex: 2, word: 'i' },
      { tokenIndex: 2, word: 'am' },
      { tokenIndex: 3, word: 'ready' },
    ])
    expect(plainWordsOf("It's fine. I'm ready.")).toHaveLength(4)
    expect(lexicalWordsOf("It's fine. I'm ready.")).toHaveLength(6)
  })

  it("don't / won't / can't / shan't / let's / we're / they've / he'll", () => {
    expect(words("Don't stop, we're here; they've gone and he'll know.")).toEqual([
      'do', 'not', 'stop', 'we', 'are', 'here', 'they', 'have', 'gone', 'and', 'he', 'will', 'know',
    ])
    expect(words("I won't and I can't, let's not, she shan't.")).toEqual([
      'i', 'will', 'not', 'and', 'i', 'can', 'not', 'let', 'us', 'not', 'she', 'shall', 'not',
    ])
  })

  it("'s / 'd 按后一个词判断 is/has、would/had", () => {
    expect(words("It's good.")).toEqual(['it', 'is', 'good'])
    expect(words("It's been good.")).toEqual(['it', 'has', 'been', 'good'])
    expect(words("I'd like that.")).toEqual(['i', 'would', 'like', 'that'])
    expect(words("I'd seen it.")).toEqual(['i', 'had', 'seen', 'it'])
    expect(words("I'd better go.")).toEqual(['i', 'had', 'better', 'go'])
    expect(words("What's he done?")).toEqual(['what', 'has', 'he', 'done'])
  })

  it('弯撇号、全角撇号与大小写归一；its 独立词不展开', () => {
    expect(words('I’m sure it’s its own thing.')).toEqual([
      'i', 'am', 'sure', 'it', 'is', 'its', 'own', 'thing',
    ])
    expect(expandLexicalToken(normalizeLexicalWord("I’m"))).toEqual(['i', 'am'])
    expect(words('its')).toEqual(['its'])
  })

  it('不误拆所有格 / 人名 / 固定表达；不改变原音频单元数', () => {
    const text = "O'Brien's book is on John's desk, rock 'n' roll and y'all."
    expect(words(text)).toEqual([
      "o'brien's", 'book', 'is', 'on', "john's", 'desk', 'rock', 'n', 'roll', 'and', "y'all",
    ])
    expect(plainWordsOf(text)).toHaveLength(11)
    expect(wordCountOf(text)).toBe(11)
  })

  it('纯标点 / 数字不产语法词；漏读判断仍由调用方按原 token 做', () => {
    expect(words('2024 — ...')).toEqual([])
    expect(lexicalWordsOf('Wait — what?')).toEqual([
      { tokenIndex: 0, word: 'wait' },
      { tokenIndex: 2, word: 'what' },
    ])
  })

  it('wordStatKeyOf 保留词内撇号/连字符（不再把 don’t 改成 dont）', () => {
    expect(wordStatKeyOf("Don’t.")).toBe("don't")
    expect(wordStatKeyOf("O'Brien,")).toBe("o'brien")
    expect(wordStatKeyOf('mother-in-law')).toBe('mother-in-law')
    expect(wordStatKeyOf('Count.')).toBe('count')
  })
})
