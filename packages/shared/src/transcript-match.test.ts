import { describe, expect, it } from 'vitest'

import {
  TRANSCRIPT_MATCH_MAX_ERRORS,
  TRANSCRIPT_MATCH_MAX_WER,
  TRANSCRIPT_MATCH_MIN_ERRORS,
  allowedWrongWordsOf,
  transcriptMatchOf,
  transcriptTokensOf,
  wordMismatchContent,
  wrongWordsOf,
} from './transcript-match'

describe('allowedWrongWordsOf —— 错词容错数', () => {
  it('⭐ 15% 向下取整；下限 1 个词、上限 10 个词', () => {
    expect(TRANSCRIPT_MATCH_MAX_WER).toBe(0.15)
    expect(TRANSCRIPT_MATCH_MIN_ERRORS).toBe(1)
    expect(TRANSCRIPT_MATCH_MAX_ERRORS).toBe(10)
    expect(allowedWrongWordsOf(0)).toBe(0)
    expect(allowedWrongWordsOf(-3)).toBe(0)
    expect(allowedWrongWordsOf(Number.NaN)).toBe(0)
    /** 短句：15% 不足 1 个词也按 1 个容错 */
    expect(allowedWrongWordsOf(1)).toBe(1)
    expect(allowedWrongWordsOf(4)).toBe(1)
    expect(allowedWrongWordsOf(5)).toBe(1)
    expect(allowedWrongWordsOf(6)).toBe(1)
    expect(allowedWrongWordsOf(7)).toBe(1)
    expect(allowedWrongWordsOf(10)).toBe(1)
    expect(allowedWrongWordsOf(13)).toBe(1)
    /** 按 15% 向下取整 */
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
    expect(m.allowedErrors).toBe(1)
  })

  it('⭐ 下限 1 个错词：5 词句错 / 漏 / 多 1 个都通过（WER 20% 也只作诊断），2 个不同错词拒绝', () => {
    const five = 'one two three four five'
    const wrongOne = transcriptMatchOf(five, 'one two three four six')
    expect(wrongOne.matched).toBe(true)
    expect(wrongOne.allowedErrors).toBe(1)
    expect(wrongOne.wrongWords).toEqual(['five'])
    /** WER 仍如实算作诊断，但不再卡门槛（5 词错 1 个 = 20% > 15% 也通过） */
    expect(wrongOne.wer).toBe(0.2)
    expect(transcriptMatchOf(five, 'one two three four').matched).toBe(true)
    expect(transcriptMatchOf(five, 'one two three four five six').matched).toBe(true)
    /** 两个不同错词 > 允许 1 个 */
    expect(transcriptMatchOf(five, 'one two three four six seven').matched).toBe(false)
    expect(transcriptMatchOf(five, 'completely different words here now').matched).toBe(false)
  })

  it('⭐ 相同单词错多次只算 1 个错词：两处 the 都错 / 重复多读 hello 都通过下限 1', () => {
    const twoThe = transcriptMatchOf('the cat and the dog', 'a cat and a dog')
    expect(twoThe.wrongWords).toEqual(['the'])
    expect(twoThe.wer).toBe(0.4)
    expect(twoThe.allowedErrors).toBe(1)
    expect(twoThe.matched).toBe(true)
    const repeatHello = transcriptMatchOf('hello world', 'hello hello hello world')
    expect(repeatHello.wrongWords).toEqual(['hello'])
    expect(repeatHello.allowedErrors).toBe(1)
    expect(repeatHello.matched).toBe(true)
    const repeatOne = transcriptMatchOf('one two three', 'one one one two three')
    expect(repeatOne.wrongWords).toEqual(['one'])
    expect(repeatOne.matched).toBe(true)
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

  it('⭐ 7 词允许 1 个错词：错 1 个通过、2 个不同错词拒绝', () => {
    const seven = 'one two three four five six seven'
    expect(transcriptMatchOf(seven, 'one two three four five six wrong').matched).toBe(true)
    expect(transcriptMatchOf(seven, 'one two three four five wrong1 wrong2').matched).toBe(false)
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

  it('ASR 里夹的中文语气词/符号不参与英文词序列；短句 2 个不同错词拒绝', () => {
    expect(transcriptMatchOf('Innovation is not merely the introduction', '嗯 Innovation is not merely the introduction').matched).toBe(true)
    expect(transcriptMatchOf('the cat sat', 'de cat sat').matched).toBe(true)
    expect(transcriptMatchOf('the cat sat', 'de bat sat').matched).toBe(false)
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
