import { describe, expect, it } from 'vitest'

import { MAX_DICT_WORD_LENGTH, parseDictQuery, parseYoudaoEntry, stripHtml } from './dict'

/**
 * 有道的响应形状是**实测**出来的（2026-12-14 用 curl 拉了 opportunity /
 * resilient / opportunities / seashells / asdfgh）。这里只留解析要用的片段，
 * 但字段形状保持原样 —— 包括那几个"同一个字段两种形状"的坑：
 *   · `return-phrase` 有时是字符串、有时是 `{ l: { i } }`；
 *   · 屈折形的原形在 `prototype`，不在 `return-phrase`；
 *   · 变体在 `expand_ec.word[0].wfs`，不是每个词都有；
 *   · 助记可能来自 `wordMnemonic.homophoneMnemonics` / `individual.mnemonic`。
 */

const opportunity = {
  ec: {
    word: [
      {
        usphone: 'ˌɑːpərˈtuːnəti',
        ukphone: 'ˌɒpəˈtjuːnəti',
        'return-phrase': 'opportunity',
        trs: [{ tr: [{ l: { i: ['n. 时机，机会；机遇'] } }] }],
      },
    ],
  },
  simple: { word: [{ usphone: 'ˌɑːpərˈtuːnəti', ukphone: 'ˌɒpəˈtjuːnəti' }] },
  expand_ec: {
    word: [
      {
        wfs: [
          { name: '复数', value: 'opportunities' },
          { name: '复数', value: 'opportunities' },
        ],
      },
    ],
  },
  blng_sents_part: {
    'sentence-pair': [
      {
        sentence: 'An opportunity like this comes once in a lifetime.',
        'sentence-translation': '像这样的机会一生也许只会遇到一次。',
      },
      {
        sentence: 'I had an opportunity to go to New York and study.',
        'sentence-translation': '我曾有过一个去纽约学习的机会。',
      },
      {
        sentence: 'Third <b>opportunity</b> example.',
        'sentence-translation': '第三条。',
      },
      {
        sentence: 'Fourth <b>opportunity</b> example.',
        'sentence-translation': '第四条（应被截掉）。',
      },
    ],
  },
  wordMnemonic: {
    homophoneMnemonics: [
      { segments: [], story: '阿婆用破桶收集废旧IT电脑，抓住了发财的好机会！' },
      { segments: [], story: '阿婆用破桶收集废旧IT电脑，抓住了发财的好机会！' },
    ],
  },
  individual: { mnemonic: { method: 'op（朝向）+ portun（港口）+ ity（名词）→ 时机' } },
  aiDefinition: {
    words: [
      {
        content:
          'opportunity 是名词，表示<span class="highlight-important">机会、机遇</span>。\n\n- an opportunity to do something',
      },
    ],
  },
}

const opportunities = {
  ec: {
    word: [
      {
        usphone: 'ˌɑːpərˈtuːnətiz',
        ukphone: 'ˌɒpəˈtjuːnətiz',
        'return-phrase': { l: { i: 'opportunities' } },
        prototype: 'opportunity',
        trs: [{ tr: [{ l: { i: ['n. 机会，机遇（opportunity 的复数）'] } }] }],
      },
    ],
  },
  simple: { word: [{ 'return-phrase': 'opportunities' }] },
}

const resilient = {
  ec: {
    word: [
      {
        usphone: 'rɪˈzɪliənt',
        ukphone: 'rɪˈzɪliənt',
        trs: [{ tr: [{ l: { i: ['adj. 有韧性的；有弹性的'] } }] }],
      },
    ],
  },
  simple: { word: [{ usphone: 'rɪˈzɪliənt', ukphone: 'rɪˈzɪliənt' }] },
  expand_ec: { word: [{ wfs: [{ name: '比较级', value: 'more resilient' }] }] },
  aiDefinition: { words: [{ content: 'resilient 指受到压力后能恢复。' }] },
}

describe('parseYoudaoEntry —— 有道 jsonapi → 词条', () => {
  it('音标 / 义项（按「；」拆条）/ 变体（去重）都取到', () => {
    const entry = parseYoudaoEntry(opportunity, 'opportunity')
    expect(entry).not.toBeNull()
    expect(entry?.word).toBe('opportunity')
    expect(entry?.phonetic).toEqual({ us: 'ˌɑːpərˈtuːnəti', uk: 'ˌɒpəˈtjuːnəti' })
    expect(entry?.senses).toEqual(['n. 时机，机会', '机遇'])
    expect(entry?.variants).toEqual([{ name: '复数', value: 'opportunities' }])
  })

  it('双语例句最多 3 条，并剥掉 <b>', () => {
    const entry = parseYoudaoEntry(opportunity, 'opportunity')
    expect(entry?.examples).toHaveLength(3)
    expect(entry?.examples[2]).toEqual({ en: 'Third opportunity example.', zh: '第三条。' })
  })

  it('助记取谐音 + 词根，各一条且去重', () => {
    const entry = parseYoudaoEntry(opportunity, 'opportunity')
    expect(entry?.mnemonics).toEqual([
      '阿婆用破桶收集废旧IT电脑，抓住了发财的好机会！',
      'op（朝向）+ portun（港口）+ ity（名词）→ 时机',
    ])
  })

  it('AI 释义只留纯文本（span 被剥掉）', () => {
    const entry = parseYoudaoEntry(opportunity, 'opportunity')
    expect(entry?.aiDefinition).toContain('机会、机遇')
    expect(entry?.aiDefinition).not.toContain('<span')
  })

  it('屈折形：headword 取 prototype，word 保留用户看到的形', () => {
    const entry = parseYoudaoEntry(opportunities, 'opportunities')
    expect(entry?.word).toBe('opportunities')
    expect(entry?.headword).toBe('opportunity')
    expect(entry?.senses[0]).toContain('复数')
  })

  it('没有变体 / 助记 / AI 释义时是空数组 / 空串，不硬凑', () => {
    const entry = parseYoudaoEntry(resilient, 'resilient')
    expect(entry?.variants).toEqual([{ name: '比较级', value: 'more resilient' }])
    expect(entry?.mnemonics).toEqual([])
    expect(entry?.examples).toEqual([])
    expect(entry?.aiDefinition).toBe('resilient 指受到压力后能恢复。')
  })

  it('查不到（只有几个空 key）→ null', () => {
    expect(parseYoudaoEntry({ web_trans: {}, meta: {} }, 'asdfgh')).toBeNull()
    expect(parseYoudaoEntry(null, 'asdfgh')).toBeNull()
    expect(parseYoudaoEntry({}, '')).toBeNull()
  })

  it('有词条但既没义项也没例句 → null（加进去也没法复习）', () => {
    expect(parseYoudaoEntry({ ec: { word: [{ usphone: 'x' }] } }, 'word')).toBeNull()
  })

  it('返回的 word 一律清洗成小写词形', () => {
    expect(parseYoudaoEntry(opportunity, '  Opportunity. ')?.word).toBe('opportunity')
  })
})

describe('stripHtml —— AI 释义的清洗', () => {
  it('剥标签、保留换行、解常见实体', () => {
    expect(stripHtml('<p>a</p><span class="x">b</span><br/>c&nbsp;&amp;&nbsp;d')).toBe(
      'a\nb\nc & d',
    )
  })
})

describe('parseDictQuery —— 公开查词输入约束', () => {
  it('只收字母与词内撇号 / 连字符，返回小写词形', () => {
    expect(parseDictQuery('  Opportunity  ')).toBe('opportunity')
    expect(parseDictQuery("O'Brien")).toBe("o'brien")
    expect(parseDictQuery('growth-driven')).toBe('growth-driven')
    expect(parseDictQuery("rock'n'roll")).toBe("rock'n'roll")
  })

  it('超长、空白、数字、常见标点、首尾符号都拒绝', () => {
    expect(parseDictQuery('a'.repeat(MAX_DICT_WORD_LENGTH + 1))).toBeNull()
    expect(parseDictQuery('a'.repeat(MAX_DICT_WORD_LENGTH))).toBe('a'.repeat(MAX_DICT_WORD_LENGTH))
    for (const bad of ['', '   ', 'two words', 'word.', 'word,', '123', 'a1', "'word", 'word-', 'it’s']) {
      expect(parseDictQuery(bad), bad).toBeNull()
    }
  })
})
