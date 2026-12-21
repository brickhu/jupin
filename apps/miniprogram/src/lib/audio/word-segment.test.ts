import { describe, expect, it } from 'vitest'

import { wordSegmentOf } from './word-segment'

const info = (over: Record<string, unknown> = {}) => ({
  audio: { src: 'wxfile://sentence.mp3', durationMs: 3000 },
  words: ['Hello', 'brave', 'world'],
  timing: { starts: [100, 500, 1100], ends: [420, 1000, 1600] },
  ...over,
})

describe('wordSegmentOf —— 从当前句 TTS 原声切出这个词', () => {
  it('⭐ 用 TTS 对齐的 startMs / endMs，返回本地音频 + 区间', () => {
    expect(wordSegmentOf(info(), 1)).toEqual({
      src: 'wxfile://sentence.mp3',
      startMs: 500,
      endMs: 1000,
    })
    expect(wordSegmentOf(info(), 2)).toEqual({
      src: 'wxfile://sentence.mp3',
      startMs: 1100,
      endMs: 1600,
    })
  })

  it('没有 endMs（老调用方）⇒ 用下一词起点兜底；最后一个词用音频时长', () => {
    const old = info({ timing: { starts: [100, 500, 1100] } })
    expect(wordSegmentOf(old, 0)).toEqual({ src: 'wxfile://sentence.mp3', startMs: 100, endMs: 500 })
    expect(wordSegmentOf(old, 2)).toEqual({
      src: 'wxfile://sentence.mp3',
      startMs: 1100,
      endMs: 3000,
    })
  })

  it('没有时长 ⇒ 最后一个词兜底 +600ms；end 超出音频时长则夹到时长', () => {
    const noDur = info({
      audio: { src: 'wxfile://sentence.mp3' },
      timing: { starts: [0] },
      words: ['Hello'],
    })
    expect(wordSegmentOf(noDur, 0)).toEqual({ src: 'wxfile://sentence.mp3', startMs: 0, endMs: 600 })
    const tooLong = info({ audio: { src: 'wxfile://sentence.mp3', durationMs: 700 } })
    expect(wordSegmentOf(tooLong, 1)?.endMs).toBe(700)
  })

  it('⭐ 对不上就返回 null（回退词典音）：没音频 / 没时间戳 / 词数不符 / 下标越界 / 区间非法', () => {
    expect(wordSegmentOf(null, 0)).toBeNull()
    expect(wordSegmentOf(info({ audio: null }), 0)).toBeNull()
    expect(wordSegmentOf(info({ audio: { src: '' } }), 0)).toBeNull()
    expect(wordSegmentOf(info({ timing: null }), 0)).toBeNull()
    expect(wordSegmentOf(info({ timing: { starts: [] } }), 0)).toBeNull()
    expect(wordSegmentOf(info({ words: ['Hello', 'world'] }), 0)).toBeNull()
    expect(wordSegmentOf(info(), -1)).toBeNull()
    expect(wordSegmentOf(info(), 3)).toBeNull()
    /** 起点比整条音频还靠后：夹到时长后区间不成立 ⇒ 不切（回退词典音） */
    expect(
      wordSegmentOf(
        info({
          audio: { src: 'wxfile://sentence.mp3', durationMs: 300 },
          timing: { starts: [500], ends: [400] },
          words: ['x'],
        }),
        0,
      ),
    ).toBeNull()
  })
})
