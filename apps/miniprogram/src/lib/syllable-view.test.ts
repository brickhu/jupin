import { describe, expect, it } from 'vitest'

import { dotPlaceholders, syllablePartsOf, syllablePartsOfWord } from './syllable-view'

describe('syllablePartsOf —— 录音面板的音节切分', () => {
  it('多音节：每个音节各取首字母（absolutely → a / s / l）', () => {
    const parts = syllablePartsOf('absolutely', ['ab', 'solute', 'ly'])
    expect(parts.map((p) => p.lead)).toEqual(['a', 's', 'l'])
    expect(parts.map((p) => p.pre + p.lead + p.rest).join('')).toBe('absolutely')
  })

  it('单音节：整词只有一个首字母（are → a + re）', () => {
    expect(syllablePartsOf('are', ['are'])).toEqual([{ pre: '', lead: 'a', rest: 're' }])
  })

  it('没有 syllables ⇒ 整词一块（首字母照样亮）', () => {
    expect(syllablePartsOf('word')).toEqual([{ pre: '', lead: 'w', rest: 'ord' }])
  })

  it('标点跟着音节：开头的引号不上色，词尾逗号留在 rest', () => {
    expect(syllablePartsOf('"you\'re', ['"you\'re'])).toEqual([{ pre: '"', lead: 'y', rest: "ou're" }])
    const parts = syllablePartsOf('disagree,', ['dis', 'agree,'])
    expect(parts[1]).toEqual({ pre: '', lead: 'a', rest: 'gree,' })
  })

  it('⚠️ 拼不回去（数据与正文不同源）⇒ 整词一块，绝不切歪', () => {
    expect(syllablePartsOf('hello', ['he', 'lo'])).toEqual([{ pre: '', lead: 'h', rest: 'ello' }])
  })

  it('纯标点 / 空词也不炸', () => {
    expect(syllablePartsOf(',', [','])).toEqual([{ pre: ',', lead: '', rest: '' }])
    expect(syllablePartsOf('')).toEqual([{ pre: '', lead: '', rest: '' }])
  })
})

describe('syllablePartsOfWord —— 播放器 token（词已与标点拆开）', () => {
  it('分块里的尾部标点要裁掉（disagree + [dis, agree,]）', () => {
    const parts = syllablePartsOfWord('disagree', ['dis', 'agree,'])
    expect(parts.map((p) => p.lead)).toEqual(['d', 'a'])
    expect(parts.map((p) => p.pre + p.lead + p.rest).join('')).toBe('disagree')
  })

  it('定位不到 / 拼不全 ⇒ 整词一块', () => {
    expect(syllablePartsOfWord('hello', ['he', 'lo'])).toEqual([{ pre: '', lead: 'h', rest: 'ello' }])
    expect(syllablePartsOfWord('word')).toEqual([{ pre: '', lead: 'w', rest: 'ord' }])
  })
})

describe('dotPlaceholders —— 金句复述的灰色圆点占位', () => {
  it('一个字符一颗：长度 = 字符数，序号从 0 起', () => {
    expect(dotPlaceholders('ab')).toEqual([0, 1])
    expect(dotPlaceholders('solute')).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('词内撇号 / 连字符 / 首尾引号都占一个字符位；空串没有圆点', () => {
    expect(dotPlaceholders("don't")).toHaveLength(5)
    expect(dotPlaceholders('well-known')).toHaveLength(10)
    expect(dotPlaceholders('"hi"')).toHaveLength(4)
    expect(dotPlaceholders('')).toEqual([])
  })

  it('按码点计数，不把一个 emoji 拆成两颗', () => {
    expect(dotPlaceholders('a😀b')).toEqual([0, 1, 2])
  })
})
