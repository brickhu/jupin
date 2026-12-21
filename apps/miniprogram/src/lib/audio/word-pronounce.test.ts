import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  lookupWord: vi.fn(),
  dictAudioSrc: vi.fn(),
  markDictWordKnown: vi.fn(),
  speak: vi.fn(),
  playAudioUrl: vi.fn(),
}))

vi.mock('../api/dict', () => ({ lookupWord: m.lookupWord }))
vi.mock('../playback', () => ({ playAudioUrl: m.playAudioUrl }))
vi.mock('./dict-audio', () => ({
  dictAudioSrc: m.dictAudioSrc,
  markDictWordKnown: m.markDictWordKnown,
}))
vi.mock('./tts', () => ({ speak: m.speak }))

import { playWordPronunciation } from './word-pronounce'

const REF = { full: 'dict/hello-us.mp3', kind: 'dict' }

beforeEach(() => {
  vi.clearAllMocks()
  m.lookupWord.mockResolvedValue({ entry: { audio: { us: REF } } })
  m.dictAudioSrc.mockResolvedValue('static://hello.mp3')
  m.playAudioUrl.mockResolvedValue(undefined)
  m.speak.mockResolvedValue('tts://hello.mp3')
})

describe('playWordPronunciation —— 短按听词的发音链路', () => {
  it('⭐ 有 TTS 原声切片 ⇒ 直接切本地标准音，不查词典、不等网络', async () => {
    const ok = await playWordPronunciation('hello', {
      segment: { src: 'wxfile://sentence.mp3', startMs: 420, endMs: 760 },
    })

    expect(ok).toBe(true)
    expect(m.lookupWord).not.toHaveBeenCalled()
    expect(m.dictAudioSrc).not.toHaveBeenCalled()
    expect(m.playAudioUrl).toHaveBeenCalledTimes(1)
    expect(m.playAudioUrl).toHaveBeenCalledWith(
      'wxfile://sentence.mp3',
      '单词原声',
      expect.any(Function),
      { startMs: 420, endMs: 760 },
    )
  })

  it('切片播不出来 ⇒ 回退到词典链路（静态词典音频照常出声）', async () => {
    m.playAudioUrl.mockRejectedValueOnce(new Error('这段原声切不出来'))

    const ok = await playWordPronunciation('hello', {
      segment: { src: 'wxfile://sentence.mp3', startMs: 420, endMs: 760 },
    })

    expect(ok).toBe(true)
    expect(m.lookupWord).toHaveBeenCalledWith('hello')
    expect(m.playAudioUrl).toHaveBeenLastCalledWith(
      'static://hello.mp3',
      '词典发音',
      expect.any(Function),
    )
  })

  it('⭐ 静态词典音频优先（用词条里的 us 引用），成功后记下 known', async () => {
    const ok = await playWordPronunciation('  Hello. ')

    expect(ok).toBe(true)
    expect(m.lookupWord).toHaveBeenCalledWith('Hello.')
    expect(m.dictAudioSrc).toHaveBeenCalledWith('Hello.', 1, REF)
    expect(m.playAudioUrl).toHaveBeenCalledWith('static://hello.mp3', '词典发音', expect.any(Function))
    expect(m.markDictWordKnown).toHaveBeenCalledWith('Hello.')
    expect(m.speak).not.toHaveBeenCalled()
  })

  it('静态音频播不出来 ⇒ 退微信 TTS，并正常返回已出声', async () => {
    m.playAudioUrl.mockRejectedValueOnce(new Error('词典音频失败'))

    const ok = await playWordPronunciation('hello')

    expect(ok).toBe(true)
    expect(m.speak).toHaveBeenCalledWith('hello')
    expect(m.playAudioUrl).toHaveBeenLastCalledWith('tts://hello.mp3', '插件发音', expect.any(Function))
    expect(m.markDictWordKnown).not.toHaveBeenCalled()
  })

  it('拿不到任何地址（空串）⇒ 直接走 TTS，不空播', async () => {
    m.dictAudioSrc.mockResolvedValue('')

    await expect(playWordPronunciation('hello')).resolves.toBe(true)
    expect(m.playAudioUrl).toHaveBeenCalledTimes(1)
    expect(m.playAudioUrl).toHaveBeenCalledWith('tts://hello.mp3', '插件发音', expect.any(Function))
  })

  it('⭐ isLive 翻假（换词 / 切屏之后）⇒ 晚到的旧请求不取音、不出声', async () => {
    let live = true
    m.lookupWord.mockImplementation(async () => {
      live = false
      return { entry: null, error: '晚到了' }
    })

    const ok = await playWordPronunciation('late', { isLive: () => live })

    expect(ok).toBe(false)
    expect(m.dictAudioSrc).not.toHaveBeenCalled()
    expect(m.playAudioUrl).not.toHaveBeenCalled()
    expect(m.speak).not.toHaveBeenCalled()
  })

  it('三条音源都不行 ⇒ 返回 false（页面据此提示）', async () => {
    m.playAudioUrl.mockRejectedValue(new Error('放不出来'))
    m.speak.mockRejectedValue(new Error('插件不可用'))

    await expect(playWordPronunciation('hello')).resolves.toBe(false)
  })

  it('空词不发请求（不浪费一次查词）', async () => {
    await expect(playWordPronunciation('   ')).resolves.toBe(false)
    expect(m.lookupWord).not.toHaveBeenCalled()
  })
})
