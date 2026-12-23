import { describe, expect, it } from 'vitest'

import { transcriptMatchOf, transcriptTokensOf, TRANSCRIPT_MATCH_MAX_WER, wordMismatchContent } from './transcript-match'

describe('transcriptMatchOf —— 内容门槛', () => {
  it('归一化：大小写 / 标点 / 弯撇号 / 连字符不敏感', () => {
    expect(transcriptTokensOf("Don’t stop—it's well-known, 2026.")).toEqual(['dont', 'stop', 'its', 'well', 'known', '2026'])
    expect(transcriptMatchOf('Simplicity is the ultimate sophistication.', 'simplicity is the ultimate sophistication').matched).toBe(true)
  })

  it('≤20% 词错仍算对得上（原文 5 词，错 1 个 = 0.2）', () => {
    expect(TRANSCRIPT_MATCH_MAX_WER).toBe(0.2)
    expect(transcriptMatchOf('one two three four five', 'one two three four FIVE').matched).toBe(true)
    expect(transcriptMatchOf('one two three four five', 'one two three four six').matched).toBe(true)
  })

  it('超过 20% 或整句别的 → 对不上', () => {
    const r = transcriptMatchOf('one two three four five', 'one two three four x y')
    expect(r.matched).toBe(false)
    expect(r.wer).toBeGreaterThan(0.2)
    expect(transcriptMatchOf('one two three four five', 'completely different words here now').matched).toBe(false)
  })

  it('漏词计数；ASR 中夹中文语气词被忽略', () => {
    expect(transcriptMatchOf('Simplicity is ultimate', 'simplicity is').matched).toBe(false)
    expect(transcriptMatchOf('Innovation is not merely the introduction', '嗯 Innovation is not merely the introduction').matched).toBe(true)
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
