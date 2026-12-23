import { describe, expect, it } from 'vitest'

import { TRANSCRIPT_MATCH_MAX_WER, transcriptMatchOf, transcriptTokensOf, wordMismatchContent } from './transcript-match'

describe('transcriptMatchOf —— 内容门槛', () => {
  it('容错率常量 = 15%', () => {
    expect(TRANSCRIPT_MATCH_MAX_WER).toBe(0.15)
  })

  it('归一化：大小写 / 标点 / 弯撇号 / 连字符不敏感', () => {
    expect(transcriptTokensOf("Don’t stop—it's well-known, 2026.")).toEqual(['dont', 'stop', 'its', 'well', 'known', '2026'])
    expect(transcriptMatchOf('Simplicity is the ultimate sophistication.', 'simplicity is the ultimate sophistication').matched).toBe(true)
  })

  it('超出 15% 容差的对不上（5 词错 / 漏 / 多 1 个 = 20% 仍拒绝）', () => {
    expect(transcriptMatchOf('one two three four five', 'one two three four five six').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'one two three four').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'one two three four six').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'completely different words here now').matched).toBe(false)
  })

  it('⭐⭐ 15% 容差：20 词里换 / 漏 / 多 3 个词（15%）都通过，4 个词（20%）拒绝', () => {
    const ref = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'
    const replaced3 = ref.replace(/eighteen nineteen twenty$/, 'alpha beta gamma')
    const replaced4 = ref.replace(/seventeen eighteen nineteen twenty$/, 'delta alpha beta gamma')
    const missing3 = ref.replace(/ eighteen nineteen twenty$/, '')
    const extra3 = ref + ' uh uh uh'
    const extra4 = ref + ' uh uh uh uh'
    for (const transcript of [replaced3, missing3, extra3]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.matched).toBe(true)
      expect(m.wer).toBe(0.15)
    }
    for (const transcript of [replaced4, extra4]) {
      const m = transcriptMatchOf(ref, transcript)
      expect(m.matched).toBe(false)
      expect(m.wer).toBe(0.2)
    }
    /** 漏 4 个词 = 20% > 15% */
    const missing4 = ref.replace(/ seventeen eighteen nineteen twenty$/, '')
    expect(transcriptMatchOf(ref, missing4).matched).toBe(false)
  })

  it('⭐ 短句边界：7 词错 1 个 ≈14.3% 通过，2 个拒绝；6 词错 1 个 ≈16.7% 拒绝', () => {
    const seven = 'one two three four five six seven'
    expect(transcriptMatchOf(seven, 'one two three four five six wrong').matched).toBe(true)
    expect(transcriptMatchOf(seven, 'one two three four five wrong wrong').matched).toBe(false)
    const six = 'one two three four five six'
    expect(transcriptMatchOf(six, 'one two three four five wrong').matched).toBe(false)
  })

  it('顺序 / 重复也要一致（不能只是词集合相同）', () => {
    expect(transcriptMatchOf('one two three', 'one two three').matched).toBe(true)
    expect(transcriptMatchOf('one two three', 'one three two').matched).toBe(false)
    expect(transcriptMatchOf('one two three', 'one one two three').matched).toBe(false)
  })

  it('短句里 1 个漏词 / 换词仍可能超容差；ASR 里夹的中文语气词/符号不参与英文词序列', () => {
    expect(transcriptMatchOf('Simplicity is ultimate', 'simplicity is').matched).toBe(false)
    expect(transcriptMatchOf('Innovation is not merely the introduction', '嗯 Innovation is not merely the introduction').matched).toBe(true)
    expect(transcriptMatchOf('the cat sat', 'de cat sat').matched).toBe(false)
  })

  it('空原文永不通过；空转写按 WER 1 处理', () => {
    expect(transcriptMatchOf('', '').matched).toBe(false)
    expect(transcriptMatchOf('hello world', '').matched).toBe(false)
  })
})

describe('wordMismatchContent —— ASR 对不上时给用户看的具体词', () => {
  it('把「原词 → ASR 听成」写成人话；漏词/多词也有说法', () => {
    expect(wordMismatchContent('the cat sat', 'de cat sat')).toBe('the 你发成了de')
    expect(wordMismatchContent('the cat sat', 'cat sat')).toBe('the 没读出来')
    expect(wordMismatchContent('the cat sat', 'the big cat sat')).toContain('多读了')
  })
})
