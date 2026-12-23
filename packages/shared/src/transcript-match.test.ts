import { describe, expect, it } from 'vitest'

import { transcriptMatchOf, transcriptTokensOf, wordMismatchContent } from './transcript-match'

describe('transcriptMatchOf —— 内容门槛', () => {
  it('归一化：大小写 / 标点 / 弯撇号 / 连字符不敏感', () => {
    expect(transcriptTokensOf("Don’t stop—it's well-known, 2026.")).toEqual(['dont', 'stop', 'its', 'well', 'known', '2026'])
    expect(transcriptMatchOf('Simplicity is the ultimate sophistication.', 'simplicity is the ultimate sophistication').matched).toBe(true)
  })

  it('多读 / 漏读 / 读成别的词，任一差异一律对不上（不看比例）', () => {
    expect(transcriptMatchOf('one two three four five', 'one two three four five six').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'one two three four').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'one two three four six').matched).toBe(false)
    expect(transcriptMatchOf('one two three four five', 'completely different words here now').matched).toBe(false)
  })

  it('顺序 / 重复也要一致（不能只是词集合相同）', () => {
    expect(transcriptMatchOf('one two three', 'one two three').matched).toBe(true)
    expect(transcriptMatchOf('one two three', 'one three two').matched).toBe(false)
    expect(transcriptMatchOf('one two three', 'one one two three').matched).toBe(false)
  })

  it('漏任何一个词都不过；ASR 里夹的中文语气词/符号不参与英文词序列', () => {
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
