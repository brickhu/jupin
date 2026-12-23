import { describe, expect, it } from 'vitest'

import {
  TRANSCRIPT_MATCH_MAX_ERRORS,
  TRANSCRIPT_MATCH_MAX_WER,
  allowedWrongWordsOf,
  nonEnglishContentOf,
  repetitionsOf,
  transcriptMatchOf,
  transcriptTokensOf,
  wordMismatchContent,
  wrongWordsOf,
} from './transcript-match'

describe('allowedWrongWordsOf —— 错词容错数', () => {
  it('⭐ 只按 15% 向下取整，无下限（短句可为 0）；上限 10 个词', () => {
    expect(TRANSCRIPT_MATCH_MAX_WER).toBe(0.15)
    expect(TRANSCRIPT_MATCH_MAX_ERRORS).toBe(10)
    expect(allowedWrongWordsOf(0)).toBe(0)
    expect(allowedWrongWordsOf(-3)).toBe(0)
    expect(allowedWrongWordsOf(Number.NaN)).toBe(0)
    /** 无下限：15% 不足 1 个词时就是 0 容错 */
    expect(allowedWrongWordsOf(1)).toBe(0)
    expect(allowedWrongWordsOf(4)).toBe(0)
    expect(allowedWrongWordsOf(5)).toBe(0)
    expect(allowedWrongWordsOf(6)).toBe(0)
    /** 7 词 15% = 1.05 → 1 */
    expect(allowedWrongWordsOf(7)).toBe(1)
    expect(allowedWrongWordsOf(10)).toBe(1)
    expect(allowedWrongWordsOf(13)).toBe(1)
    expect(allowedWrongWordsOf(14)).toBe(2)
    expect(allowedWrongWordsOf(20)).toBe(3)
    expect(allowedWrongWordsOf(33)).toBe(4)
    expect(allowedWrongWordsOf(34)).toBe(5)
    expect(allowedWrongWordsOf(40)).toBe(6)
    expect(allowedWrongWordsOf(66)).toBe(9)
    /** 上限 10：80 词不按 15% 放到 12 个 */
    expect(allowedWrongWordsOf(67)).toBe(10)
    expect(allowedWrongWordsOf(80)).toBe(10)
    expect(allowedWrongWordsOf(100)).toBe(10)
    expect(allowedWrongWordsOf(1000)).toBe(10)
  })
})

describe('wrongWordsOf / repetitionsOf —— 相同单词错多次只算一个错词；重复词单独计', () => {
  it('⭐ 原文里同一个词错两处 ⇒ 1 个错词；多读原文已有的词 ⇒ 不算错词、进 repetitions', () => {
    expect(wrongWordsOf('the cat and the dog', 'a cat and a dog')).toEqual(['the'])
    expect(wrongWordsOf('hello world', 'hello hello hello world')).toEqual([])
    expect(repetitionsOf('hello world', 'hello hello hello world')).toEqual(['hello', 'hello'])
    expect(wrongWordsOf('it is good', 'it it is good')).toEqual([])
    expect(repetitionsOf('it is good', 'it it is good')).toEqual(['it'])
  })

  it('不同的错词各算一个；换词 / 漏词记原词，多读记听到的词', () => {
    expect(wrongWordsOf('one two three four five', 'one two three four six')).toEqual(['five'])
    expect(wrongWordsOf('the cat sat', 'the big cat sat')).toEqual(['big'])
    expect(wrongWordsOf('one two three', 'one three two')).toEqual(['two', 'three'])
    expect(wrongWordsOf('the cat sat', 'cat sat')).toEqual(['the'])
    expect(wrongWordsOf('one two three', 'one two')).toEqual(['three'])
  })
})

describe('transcriptMatchOf —— 内容门槛', () => {
  it('归一化：大小写 / 标点 / 弯撇号 / 连字符不敏感', () => {
    expect(transcriptTokensOf("Don’t stop—it's well-known, 2026.")).toEqual(['dont', 'stop', 'its', 'well', 'known', '2026'])
    const m = transcriptMatchOf('Simplicity is the ultimate sophistication.', 'simplicity is the ultimate sophistication')
    expect(m.matched).toBe(true)
    expect(m.wrongWords).toEqual([])
    expect(m.allowedErrors).toBe(0)
  })

  it('⭐ 无下限：短句 0 容错 —— 5 / 6 词错 1 个都拒绝；7 词错 1 个通过、2 个不同错词拒绝', () => {
    const five = 'one two three four five'
    const wrongFive = transcriptMatchOf(five, 'one two three four six')
    expect(wrongFive.matched).toBe(false)
    expect(wrongFive.allowedErrors).toBe(0)
    expect(wrongFive.wrongWords).toEqual(['five'])
    /** WER 仍如实算作诊断 */
    expect(wrongFive.wer).toBe(0.2)
    expect(transcriptMatchOf(five, 'one two three four').matched).toBe(false)
    expect(transcriptMatchOf(five, 'one two three four five six').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five six', 'one two three four five wrong').matched).toBe(false)

    const seven = 'one two three four five six seven'
    const wrongSeven = transcriptMatchOf(seven, 'one two three four five six wrong')
    expect(wrongSeven.matched).toBe(true)
    expect(wrongSeven.allowedErrors).toBe(1)
    expect(wrongSeven.wer).toBe(0.1429)
    expect(transcriptMatchOf(seven, 'one two three four five wrong1 wrong2').matched).toBe(false)
  })

  it('⭐ 相同单词错多次只算 1 个错词：7 词句两处 the 都错只算 1 个（允许 1 个）仍通过；5 词 0 容错仍拒绝', () => {
    const twoThe = transcriptMatchOf('the cat and the dog ran fast', 'a cat and a dog ran fast')
    expect(twoThe.wrongWords).toEqual(['the'])
    expect(twoThe.allowedErrors).toBe(1)
    expect(twoThe.wer).toBe(0.2857)
    expect(twoThe.matched).toBe(true)
    const shortTwoThe = transcriptMatchOf('the cat and the dog', 'a cat and a dog')
    expect(shortTwoThe.wrongWords).toEqual(['the'])
    expect(shortTwoThe.allowedErrors).toBe(0)
    expect(shortTwoThe.matched).toBe(false)
    const repeatHello = transcriptMatchOf('hello world one two three four five', 'hello hello world one two three four five')
    expect(repeatHello.wrongWords).toEqual([])
    expect(repeatHello.repetitions).toEqual(['hello'])
    expect(repeatHello.allowedErrors).toBe(1)
    expect(repeatHello.matched).toBe(true)
  })

  it('⭐⭐ 15% 取整：20 词里 3 个不同错词 / 漏词 / 多词通过，4 个拒绝', () => {
    const ref = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango'
    const replaced3 = ref.replace(/romeo sierra tango$/, 'wronga wrongb wrongc')
    const replaced4 = ref.replace(/quebec romeo sierra tango$/, 'wrongd wronga wrongb wrongc')
    const missing3 = ref.replace(/ romeo sierra tango$/, '')
    const missing4 = ref.replace(/ quebec romeo sierra tango$/, '')
    const extra3 = ref + ' extraa extrab extrac'
    const extra4 = ref + ' extraa extrab extrac extrad'
    for (const transcript of [replaced3, missing3, extra3]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.matched).toBe(true)
      expect(m.allowedErrors).toBe(3)
      expect(m.wrongWords).toHaveLength(3)
      expect(m.wer).toBe(0.15)
    }
    for (const transcript of [replaced4, missing4, extra4]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.matched).toBe(false)
      expect(m.wrongWords).toHaveLength(4)
      expect(m.wer).toBe(0.2)
    }
  })

  it('⭐⭐ 最大上限 10 个词：100 词句 10 个不同错词通过，11 个拒绝（不按 15% 放到 15 个）', () => {
    const toks = Array.from({ length: 100 }, (_, i) => 'word' + i)
    const ref = toks.join(' ')
    const withWrong = (k: number) => toks.map((t, i) => (i < k ? 'mistake' + i : t)).join(' ')
    const ten = transcriptMatchOf(ref, withWrong(10))
    expect(ten.allowedErrors).toBe(10)
    expect(ten.wrongWords).toHaveLength(10)
    expect(ten.matched).toBe(true)
    const eleven = transcriptMatchOf(ref, withWrong(11))
    expect(eleven.allowedErrors).toBe(10)
    expect(eleven.wrongWords).toHaveLength(11)
    expect(eleven.matched).toBe(false)
    expect(eleven.wer).toBe(0.11)
  })

  it('⭐ 重复词不拒收（短句 0 容错也放行）；多读原文没有的词仍算错词', () => {
    const ref = 'it is good'
    const m = transcriptMatchOf(ref, 'it it is good')
    expect(m.allowedErrors).toBe(0)
    expect(m.wrongWords).toEqual([])
    expect(m.repetitions).toEqual(['it'])
    expect(m.matched).toBe(true)
    expect(m.wer).toBe(0.3333)
    const twice = transcriptMatchOf(ref, 'it it it is good')
    expect(twice.repetitions).toEqual(['it', 'it'])
    expect(twice.matched).toBe(true)
    /** 原文没有的多读词不是重复词：照常算错词，短句容错 0 ⇒ 拒绝 */
    const extra = transcriptMatchOf('the cat sat', 'the big big cat sat')
    expect(extra.wrongWords).toEqual(['big'])
    expect(extra.repetitions).toEqual([])
    expect(extra.matched).toBe(false)
    /** 7 词容 1 个错词：重复 one 不算错词，无需动用容错 */
    const mix = transcriptMatchOf('one two three four five six seven', 'one one two three four five six seven')
    expect(mix.allowedErrors).toBe(1)
    expect(mix.wrongWords).toEqual([])
    expect(mix.repetitions).toEqual(['one'])
    expect(mix.matched).toBe(true)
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
    /** 拉丁字母（含变音符号）、数字、标点、emoji 不算非英文 */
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
    /** 两位年份对仍按原词展示 */
    expect(wrongWordsOf('in 2026', 'in 2027')).toEqual(['2026'])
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
    /** 3.50 与 3.5 数值相同 */
    expect(transcriptMatchOf('3.50', 'three point five').matched).toBe(true)
    expect(transcriptMatchOf('3.5%', 'three point five percent').matched).toBe(true)
    expect(transcriptMatchOf('3.5%', 'three point five pct').matched).toBe(true)
    expect(transcriptMatchOf('3.5', '3.6').matched).toBe(false)
    expect(transcriptMatchOf('2,026 people', 'two thousand and twenty-six people').matched).toBe(true)
    expect(transcriptMatchOf('2,026', '2026').matched).toBe(true)
    expect(transcriptMatchOf('one trillion', '1000000000000').matched).toBe(true)
    /** 千分位逗号不会把普通标点吃掉（a, b 仍是两个词） */
    expect(transcriptTokensOf('a, b')).toEqual(['a', 'b'])
  })

  it('顺序错误 / 短句里的错词都拒绝', () => {
    expect(transcriptMatchOf('one two three', 'one three two').matched).toBe(false)
    expect(transcriptMatchOf('the cat sat', 'de cat sat').matched).toBe(false)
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
