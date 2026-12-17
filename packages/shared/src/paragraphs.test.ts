import { splitAttribution, stripAttribution } from './paragraphs'
import { describe, expect, it } from 'vitest'
import { splitParagraphs } from './paragraphs'

describe('splitParagraphs —— 拆分是确定性的，段数 = 条数', () => {
  it('空行分段，一段一条', () => {
    expect(splitParagraphs('A one.\n\nB two.\n\nC three.')).toEqual(['A one.', 'B two.', 'C three.'])
  })

  it('多个连续空行只算一次分段（粘过来的文本常常多敲了回车）', () => {
    expect(splitParagraphs('A.\n\n\n\nB.')).toEqual(['A.', 'B.'])
    expect(splitParagraphs('A.\n   \nB.')).toEqual(['A.', 'B.'])
  })

  it('段内的单个换行是硬折行 ⇒ 合成一个空格（否则同一句会算出两个 id）', () => {
    expect(splitParagraphs('The world is like\na mirror.')).toEqual(['The world is like a mirror.'])
    // ⚠️ 这条是 id 的命脉：折过行与没折过行必须给出**同一个** text
    expect(splitParagraphs('The world is like\na mirror.')[0]).toBe(
      splitParagraphs('The world is like a mirror.')[0],
    )
  })

  it('Windows 换行、段内多空格、首尾空白都归一', () => {
    expect(splitParagraphs('  A   one. \r\n\r\n B\ttwo.  ')).toEqual(['A one.', 'B two.'])
  })

  it('空输入 / 只有空白 ⇒ 空数组（不是 [""]）', () => {
    for (const v of ['', '   ', '\n\n', undefined as unknown as string]) {
      expect(splitParagraphs(v)).toEqual([])
    }
  })

  it('不做纠错、不动标点与大小写 —— 那是 LLM 那一步的事', () => {
    expect(splitParagraphs('frown at itand it frowns.')).toEqual(['frown at itand it frowns.'])
  })
})

describe('stripAttribution', () => {
  it('去掉句末的作者署名（破折号紧跟、无空格）', () => {
    expect(stripAttribution('Always remember that you are absolutely unique. Just like everyone else.—Margaret Mead')).toBe(
      'Always remember that you are absolutely unique. Just like everyone else.',
    )
  })

  it('有空格 / en dash / 波浪号 / 双连字符 / by 都认', () => {
    expect(stripAttribution('Read more books. — Maya Angelou')).toBe('Read more books.')
    expect(stripAttribution('Read more books. – Maya Angelou')).toBe('Read more books.')
    expect(stripAttribution('Read more books. ~ Anonymous')).toBe('Read more books.')
    expect(stripAttribution('Read more books. -- Someone')).toBe('Read more books.')
    expect(stripAttribution('Read more books. — by Maya Angelou')).toBe('Read more books.')
  })

  it('正常句子里的破折号不误伤', () => {
    const s = 'He paused — and then he left the room quietly.'
    expect(stripAttribution(s)).toBe(s)
  })

  it('去掉后太短就不动（整句可能就是个署名）', () => {
    const s = 'Hi — Bob'
    expect(stripAttribution(s)).toBe(s)
  })

  it('没有署名原样返回', () => {
    const s = 'The best way to predict the future is to invent it.'
    expect(stripAttribution(s)).toBe(s)
  })
})

describe('splitAttribution —— 署名单独保存，不留在正文里', () => {
  it('拆出 em dash 后的作者（用户给的两个例子）', () => {
    expect(
      splitAttribution('“You are not a drop in the ocean. You are the entire ocean in a drop.” — Rumi'),
    ).toEqual({
      text: '“You are not a drop in the ocean. You are the entire ocean in a drop.”',
      author: 'Rumi',
    })
    expect(
      splitAttribution(
        'The splendid thing about falling apart silently... is that you can start over as many times as you like. — Sanober Khan',
      ),
    ).toEqual({
      text: 'The splendid thing about falling apart silently... is that you can start over as many times as you like.',
      author: 'Sanober Khan',
    })
  })

  it('双连字符也认；by 前缀不进入作者字段', () => {
    expect(splitAttribution('Read more books. -- Sanober Khan')).toEqual({
      text: 'Read more books.',
      author: 'Sanober Khan',
    })
    expect(splitAttribution('Read more books. — by Maya Angelou')).toEqual({
      text: 'Read more books.',
      author: 'Maya Angelou',
    })
  })

  it('没有署名 / 误伤风险（句中破折号、整句太短）⇒ author = null，正文不动', () => {
    const sentence = 'He paused — and then he left the room quietly.'
    expect(splitAttribution(sentence)).toEqual({ text: sentence, author: null })
    expect(splitAttribution('Hi — Bob')).toEqual({ text: 'Hi — Bob', author: null })
    expect(splitAttribution('The best way to predict the future is to invent it.')).toEqual({
      text: 'The best way to predict the future is to invent it.',
      author: null,
    })
  })
})
