import { describe, expect, it } from 'vitest'

import {
  TRANSCRIPT_MATCH_MAX_ERRORS,
  TRANSCRIPT_MATCH_MAX_WER,
  allowedWrongWordsOf,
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

describe('wrongWordsOf —— 相同单词错多次只算一个错词', () => {
  it('⭐ 原文里同一个词错两处 ⇒ 1 个错词；多读同样的词多遍 ⇒ 1 个错词', () => {
    expect(wrongWordsOf('the cat and the dog', 'a cat and a dog')).toEqual(['the'])
    expect(wrongWordsOf('hello world', 'hello hello hello world')).toEqual(['hello'])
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
    expect(repeatHello.wrongWords).toEqual(['hello'])
    expect(repeatHello.allowedErrors).toBe(1)
    expect(repeatHello.matched).toBe(true)
  })

  it('⭐⭐ 15% 取整：20 词里 3 个不同错词 / 漏词 / 多词通过，4 个拒绝', () => {
    const ref = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'
    const replaced3 = ref.replace(/eighteen nineteen twenty$/, 'alpha beta gamma')
    const replaced4 = ref.replace(/seventeen eighteen nineteen twenty$/, 'delta alpha beta gamma')
    const missing3 = ref.replace(/ eighteen nineteen twenty$/, '')
    const missing4 = ref.replace(/ seventeen eighteen nineteen twenty$/, '')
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

  it('顺序错误 / 短句里的错词都拒绝；ASR 里夹的中文语气词/符号不参与英文词序列', () => {
    expect(transcriptMatchOf('one two three', 'one three two').matched).toBe(false)
    expect(transcriptMatchOf('Innovation is not merely the introduction', '嗯 Innovation is not merely the introduction').matched).toBe(true)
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
