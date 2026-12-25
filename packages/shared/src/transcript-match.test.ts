import { describe, expect, it } from 'vitest'

import {
  TRANSCRIPT_SIMILARITY_MIN,
  nonEnglishContentOf,
  repetitionsOf,
  transcriptCompareKeysOf,
  transcriptMatchOf,
  transcriptTokensOf,
  wordMismatchContent,
  wrongWordsOf,
} from './transcript-match'

describe('TRANSCRIPT_SIMILARITY_MIN / 归一化', () => {
  it('⭐ 相似度阈值 = 0.79，严格大于（正好 79% 不通过）', () => {
    expect(TRANSCRIPT_SIMILARITY_MIN).toBe(0.79)
  })

  it('归一化：大小写 / 标点 / 弯撇号 / 连字符 / 缩略词 / 空白不敏感', () => {
    expect(transcriptTokensOf("Don’t stop—it's well-known, 2026.")).toEqual([
      'do', 'not', 'stop', 'it', 'is', 'well', 'known', '2026',
    ])
    expect(transcriptTokensOf("we're were it's its won't wont I'm"))
      .toEqual(['we', 'are', 'were', 'it', 'is', 'its', 'will', 'not', 'will', 'not', 'i', 'am'])
    const m = transcriptMatchOf('Simplicity is the ultimate sophistication.', 'simplicity is the ultimate sophistication')
    expect(m.matched).toBe(true)
    expect(m.similarity).toBe(1)
    expect(m.wrongWords).toEqual([])
  })
})

describe('transcriptMatchOf —— 词级 Levenshtein 相似度', () => {
  it('⭐ 5 词错 / 漏 1 个 = 80% >79% 通过；多读 1 个 = 1-1/6 ≈83.3% 通过；2 个错才拒绝', () => {
    const five = 'one two three four five'
    const wrong = transcriptMatchOf(five, 'one two three four six')
    expect(wrong.similarity).toBe(0.8)
    expect(wrong.matched).toBe(true)
    expect(wrong.wer).toBe(0.2)
    expect(wrong.wrongWords).toEqual(['five'])

    const missing = transcriptMatchOf(five, 'one two three four')
    expect(missing.similarity).toBe(0.8)
    expect(missing.matched).toBe(true)

    const extra = transcriptMatchOf(five, 'one two three four five six')
    expect(extra.similarity).toBeCloseTo(1 - 1 / 6, 4)
    expect(extra.matched).toBe(true)
    expect(extra.wrongWords).toEqual(['six'])

    const twoWrong = transcriptMatchOf(five, 'one two three six seven')
    expect(twoWrong.similarity).toBeCloseTo(0.6, 4)
    expect(twoWrong.matched).toBe(false)
  })

  it('⭐ 短句：4 词错 1 个 = 75% ≤79% 拒绝；3 词顺序错 = 1/3 拒绝', () => {
    const short = transcriptMatchOf('one two three four', 'one two three five')
    expect(short.similarity).toBeCloseTo(0.75, 4)
    expect(short.matched).toBe(false)
    expect(transcriptMatchOf('one two three', 'one three two').matched).toBe(false)
    expect(transcriptMatchOf('the cat sat', 'de cat sat').matched).toBe(false)
  })

  it('⭐ 严格阈值边界：100 词错 20 个 = 80% 通过；错 21 个 = 79% 拒绝', () => {
    const toks = Array.from({ length: 100 }, (_, i) => 'word' + i)
    const ref = toks.join(' ')
    const withWrong = (k: number) => toks.map((t, i) => (i < k ? 'mistake' + i : t)).join(' ')
    const twenty = transcriptMatchOf(ref, withWrong(20))
    expect(twenty.similarity).toBe(0.8)
    expect(twenty.matched).toBe(true)
    const twentyOne = transcriptMatchOf(ref, withWrong(21))
    expect(twentyOne.similarity).toBe(0.79)
    expect(twentyOne.matched).toBe(false)
  })

  it('⭐ 20 词：4 个换词 = 80% 通过，5 个拒绝；4 个漏词 = 80% 通过，5 个拒绝', () => {
    const ref = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'
    const replaced4 = ref.replace(/quebec romeo sierra tango$/, 'wrongd wronga wrongb wrongc')
    const replaced5 = ref.replace(/papa quebec romeo sierra tango$/, 'wronge wrongd wronga wrongb wrongc')
    const missing4 = ref.replace(/ quebec romeo sierra tango$/, '')
    const missing5 = ref.replace(/ papa quebec romeo sierra tango$/, '')
    for (const transcript of [replaced4, missing4]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.similarity).toBe(0.8)
      expect(m.matched).toBe(true)
    }
    for (const transcript of [replaced5, missing5]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.similarity).toBe(0.75)
      expect(m.matched).toBe(false)
    }
  })

  it('⭐ 多读同样算编辑：20 词多读 5 个 = 1-5/25=80% 通过；多读 6 个 = 1-6/26≈76.9% 拒绝', () => {
    const ref = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'
    const extra5 = transcriptMatchOf(ref, ref + ' extraa extrab extrac extrad extrae')
    expect(extra5.similarity).toBe(0.8)
    expect(extra5.matched).toBe(true)
    const extra6 = transcriptMatchOf(ref, ref + ' extraa extrab extrac extrad extrae extraf')
    expect(extra6.similarity).toBeCloseTo(1 - 6 / 26, 4)
    expect(extra6.matched).toBe(false)
  })

  it('⭐ 通用编辑距离同样计入重复词（不再特殊豁免）：短句 it is good 多读一个 it = 3/4=75% 拒；长句多读 1 个 = 6/7≈85.7% 过', () => {
    const once = transcriptMatchOf('it is good', 'it it is good')
    expect(once.similarity).toBe(0.75)
    expect(once.matched).toBe(false)
    expect(once.repetitions).toEqual(['it'])
    expect(once.wrongWords).toEqual([])
    const triple = transcriptMatchOf('it is good', 'it it it is good')
    expect(triple.similarity).toBeCloseTo(0.6, 4)
    expect(triple.matched).toBe(false)
    expect(triple.repetitions).toEqual(['it', 'it'])
    const longOnce = transcriptMatchOf('it is good to read books', 'it it is good to read books')
    expect(longOnce.similarity).toBeCloseTo(1 - 1 / 7, 4)
    expect(longOnce.matched).toBe(true)

    const shortExtra = transcriptMatchOf('the cat sat', 'the big big cat sat')
    expect(shortExtra.matched).toBe(false)
    expect(shortExtra.wrongWords).toEqual(['big'])
  })

  it('wrongWordsOf / repetitionsOf 辅助诊断仍可看同词去重与重复项', () => {
    expect(wrongWordsOf('the cat and the dog', 'a cat and a dog')).toEqual(['the'])
    expect(wrongWordsOf('hello world', 'hello hello hello world')).toEqual([])
    expect(repetitionsOf('hello world', 'hello hello hello world')).toEqual(['hello', 'hello'])
    const twoThe = transcriptMatchOf('the cat and the dog ran fast', 'a cat and a dog ran fast')
    expect(twoThe.wrongWords).toEqual(['the'])
    expect(twoThe.similarity).toBeCloseTo(1 - 2 / 7, 4)
    expect(twoThe.matched).toBe(false)
  })

  it('⭐ 非英文内容直接拒绝：中文 / 日文 / 韩文 / 俄文（英文部分全对也不通过）', () => {
    const base = 'Innovation is not merely the introduction'
    for (const [transcript, nonEnglish] of [
      ['嗯 Innovation is not merely the introduction', '嗯'],
      ['你好 world', '你好'],
      ['こんにちは world', 'こんにちは'],
      ['안녕하세요 world', '안녕하세요'],
      ['привет world', 'привет'],
    ] as const) {
      const m = transcriptMatchOf(base, transcript)
      expect(m.nonEnglish).toBe(nonEnglish)
      expect(m.matched).toBe(false)
    }
    /** 拉丁字母（含变音符号）、数字、标点、emoji 不算非拉丁文字 */
    expect(nonEnglishContentOf('Café — don’t stop 😀 2026.')).toBe('')
    expect(nonEnglishContentOf('你好，世界！')).toBe('你好世界')
    expect(transcriptMatchOf('Café is open', 'cafe is open').nonEnglish).toBe('')
  })

  it('⭐ 英文数词与阿拉伯数字等价：Five ↔ 5、05 ↔ 5、twenty ↔ 20；错词仍显示原词形', () => {
    expect(transcriptMatchOf('Five', '5').matched).toBe(true)
    expect(transcriptMatchOf('five', '05').matched).toBe(true)
    expect(transcriptMatchOf('twenty', '20').matched).toBe(true)
    expect(transcriptMatchOf('It costs five dollars', 'It costs 5 dollars').matched).toBe(true)
    expect(transcriptMatchOf('Three apples', '3 apples').matched).toBe(true)
    expect(transcriptMatchOf('three apples', '3 apples').matched).toBe(true)
    expect(transcriptMatchOf('twenty-five people', '25 people').matched).toBe(true)
    expect(transcriptMatchOf('one hundred and five', '105').matched).toBe(true)
    expect(transcriptMatchOf('one hundred five', '105').matched).toBe(true)
    expect(wrongWordsOf('five cats', 'six cats')).toEqual(['five'])
    expect(wordMismatchContent('five cats', 'six cats')).toContain('five 你发成了six')
  })

  it('⭐ 年份：2026 ↔ twenty twenty-six / two thousand and twenty-six；1998 ↔ nineteen ninety-eight', () => {
    expect(transcriptMatchOf('In 2026 we start', 'In twenty twenty-six we start').matched).toBe(true)
    expect(transcriptMatchOf('In 2026 we start', 'In twenty twenty six we start').matched).toBe(true)
    expect(transcriptMatchOf('In 2026 we start', 'In two thousand and twenty-six we start').matched).toBe(true)
    expect(transcriptMatchOf('In two thousand twenty-six we start', 'In 2026 we start').matched).toBe(true)
    expect(transcriptMatchOf('In 1998 it began', 'In nineteen ninety-eight it began').matched).toBe(true)
    expect(transcriptMatchOf('In 1905 it began', 'In nineteen oh five it began').matched).toBe(true)
    expect(transcriptMatchOf('In 2005 it began', 'In twenty oh five it began').matched).toBe(true)
    expect(transcriptMatchOf('two thousand and five', '2005').matched).toBe(true)
    expect(transcriptMatchOf('In 2026 we start', 'In 2025 we start').matched).toBe(false)
    expect(wrongWordsOf('in 2026', 'in 2027')).toEqual(['2026'])
    expect(transcriptCompareKeysOf('In two thousand and twenty-six we start')).toEqual(['in', '2026', 'we', 'start'])
  })

  it('⭐ 百分比：10% ↔ ten percent ↔ 10 percent ↔ ten per cent；25% ↔ twenty-five percent', () => {
    for (const spoken of ['ten percent', '10 percent', 'ten per cent', '10 pct']) {
      expect(transcriptMatchOf('10% growth', `${spoken} growth`).matched).toBe(true)
    }
    expect(transcriptMatchOf('ten percent growth', '10% growth').matched).toBe(true)
    expect(transcriptMatchOf('25% growth', 'twenty-five percent growth').matched).toBe(true)
    expect(transcriptMatchOf('10% growth', '10 percent').matched).toBe(false)
    expect(transcriptMatchOf('10% growth', '20% growth').matched).toBe(false)
    expect(transcriptTokensOf('10%')).toEqual(['10', 'percent'])
    expect(transcriptTokensOf('ten per cent')).toEqual(['ten', 'percent'])
  })

  it('⭐ 小数 / 千分位 / trillion：3.5 ↔ three point five、3.5% ↔ three point five percent、2,026 ↔ 2026', () => {
    expect(transcriptMatchOf('3.5 stars', 'three point five stars').matched).toBe(true)
    expect(transcriptMatchOf('three point five', '3.5').matched).toBe(true)
    expect(transcriptMatchOf('3.56', 'three point five six').matched).toBe(true)
    expect(transcriptMatchOf('3.05', 'three point zero five').matched).toBe(true)
    expect(transcriptMatchOf('3.50', 'three point five').matched).toBe(true)
    expect(transcriptMatchOf('3.5%', 'three point five percent').matched).toBe(true)
    expect(transcriptMatchOf('3.5%', 'three point five pct').matched).toBe(true)
    expect(transcriptMatchOf('3.5', '3.6').matched).toBe(false)
    expect(transcriptMatchOf('2,026 people', 'two thousand and twenty-six people').matched).toBe(true)
    expect(transcriptMatchOf('2,026', '2026').matched).toBe(true)
    expect(transcriptMatchOf('one trillion', '1000000000000').matched).toBe(true)
    expect(transcriptTokensOf('a, b')).toEqual(['a', 'b'])
  })

  it('空原文永不通过；空转写不通过（单词语句空转写也不通过）', () => {
    expect(transcriptMatchOf('', '').matched).toBe(false)
    expect(transcriptMatchOf('hello world', '').matched).toBe(false)
    expect(transcriptMatchOf('hello', '').matched).toBe(false)
  })
})

describe('wordMismatchContent —— ASR 对不上时给用户看的具体词', () => {
  it('把「原词 → ASR 听成」写成人话；漏词/多词也有说法', () => {
    expect(wordMismatchContent('the cat sat', 'de cat sat')).toBe('the 你发成了de')
    expect(wordMismatchContent('the cat sat', 'cat sat')).toBe('the 没读出来')
    expect(wordMismatchContent('the cat sat', 'the big cat sat')).toContain('多读了')
  })
})
