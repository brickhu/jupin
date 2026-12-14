import { describe, expect, it } from 'vitest'

import {
  displayWordOf,
  highlightWordSegments,
  inlineBoldSegments,
  parseAiDefinition,
  parseSenses,
} from './dict-view'

describe('parseSenses —— 词性与义项拆两列', () => {
  it('n. / v. / adj. 都拆开', () => {
    expect(parseSenses(['n. 贝壳，贝雷', 'v. XX，XXXXXXX', 'adj. 有韧性的'])).toEqual([
      { pos: 'n.', text: '贝壳，贝雷' },
      { pos: 'v.', text: 'XX，XXXXXXX' },
      { pos: 'adj.', text: '有韧性的' },
    ])
  })

  it('没有词性前缀的行照原样进第二列', () => {
    expect(parseSenses(['（opportunity 的复数）'])).toEqual([
      { pos: '', text: '（opportunity 的复数）' },
    ])
  })

  it('空行 / 空数组不产生空行', () => {
    expect(parseSenses(['', '  ', 'n. 机会'])).toEqual([{ pos: 'n.', text: '机会' }])
    expect(parseSenses([])).toEqual([])
  })
})

describe('highlightWordSegments —— 例句只点亮整词', () => {
  it('seashell 只点 seashell，不点 seashells', () => {
    const out = highlightWordSegments('These seashells and this seashell.', ['seashell'])
    expect(out.filter((t) => t.hit).map((t) => t.text)).toEqual(['seashell'])
    expect(out.map((t) => t.text).join('')).toBe('These seashells and this seashell.')
  })

  it('大小写不敏感，标点原样保留', () => {
    const out = highlightWordSegments('The blue specks are Seashell particles.', ['Seashell'])
    const hit = out.filter((t) => t.hit)
    expect(hit).toHaveLength(1)
    expect(hit[0]?.text).toBe('Seashell')
  })

  it('多个目标词都能点（surface + headword）', () => {
    const out = highlightWordSegments('A seashell and a shell.', ['seashells', 'seashell'])
    expect(out.filter((t) => t.hit).map((t) => t.text)).toEqual(['seashell'])
  })

  it('没有目标词 / 太短的目标词 → 整段不高亮', () => {
    expect(highlightWordSegments('hello', [])).toEqual([{ text: 'hello', hit: false }])
    expect(highlightWordSegments('a cat', ['a'])).toEqual([{ text: 'a cat', hit: false }])
  })
})

describe('parseAiDefinition —— AI 释义分块', () => {
  it('### 小标题 / - 列表 / 段落 / 粗体', () => {
    const blocks = parseAiDefinition(
      '贝壳是 **seashell** 的常见对应词。\n\n### 它和 shell 有什么区别\n\nshell 更宽泛。\n- 海螺等腹足类动物\n- 蛤蜊、扇贝等双壳类动物',
    )
    expect(blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'bullet',
      'bullet',
    ])
    expect(blocks[0]?.segments).toEqual([
      { text: '贝壳是 ', bold: false },
      { text: 'seashell', bold: true },
      { text: ' 的常见对应词。', bold: false },
    ])
    expect(blocks[1]?.segments[0]?.text).toBe('它和 shell 有什么区别')
    expect(blocks[3]?.segments[0]?.text).toBe('海螺等腹足类动物')
  })

  it('空文本 → 空数组；连续空行不分出空块', () => {
    expect(parseAiDefinition('')).toEqual([])
    expect(parseAiDefinition('\n\n  \n')).toEqual([])
  })

  it('行内粗体只有一个星号时按普通文本处理', () => {
    expect(inlineBoldSegments('a *b* c')).toEqual([{ text: 'a *b* c', bold: false }])
  })
})

describe('displayWordOf —— 拼写分拍', () => {
  it('分拍拼起来等于这个词 → 用 · 连接', () => {
    expect(displayWordOf('seashell', ['sea', 'shell'])).toBe('sea·shell')
  })

  it('分拍对不上（点的是复数、分拍是原形）→ 用原词', () => {
    expect(displayWordOf('seashells', ['sea', 'shell'])).toBe('seashells')
  })

  it('没有分拍 / 只有一拍 → 原词', () => {
    expect(displayWordOf('shell')).toBe('shell')
    expect(displayWordOf('shell', ['shell'])).toBe('shell')
  })
})
