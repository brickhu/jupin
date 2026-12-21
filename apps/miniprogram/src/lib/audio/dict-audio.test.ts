import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ ensureLocalAudio: vi.fn() }))
vi.mock('./standard', () => ({ ensureLocalAudio: m.ensureLocalAudio }))

import { dictAudioSrcOfEntry } from './dict-audio'

beforeEach(() => {
  vi.clearAllMocks()
  m.ensureLocalAudio.mockResolvedValue('wxfile://hello-us.mp3')
})

describe('dictAudioSrcOfEntry —— 词典词条的发音地址', () => {
  it('⭐ 查到词但两个静态发音都是 null ⇒ 空串（跳过必然 500 的有道直连，交给微信 TTS）', async () => {
    await expect(
      dictAudioSrcOfEntry('growth-driven', 1, { audio: { us: null, uk: null } }),
    ).resolves.toBe('')
    expect(m.ensureLocalAudio).not.toHaveBeenCalled()
  })

  it('有静态发音 ⇒ 用我们自己的副本（ensureLocalAudio）', async () => {
    await expect(
      dictAudioSrcOfEntry('hello', 1, {
        audio: { us: { full: 'dict/hello-us.mp3', kind: 'cloud' }, uk: null },
      }),
    ).resolves.toBe('wxfile://hello-us.mp3')
    expect(m.ensureLocalAudio).toHaveBeenCalledWith('dict/hello-us.mp3', 'cloud')
  })

  it('词条没查到（entry 为 null / undefined）⇒ 保留有道直连兜底', async () => {
    const direct = 'https://dict.youdao.com/dictvoice?audio=hello&type=1'
    await expect(dictAudioSrcOfEntry('hello', 1, null)).resolves.toBe(direct)
    await expect(dictAudioSrcOfEntry('hello', 1, undefined)).resolves.toBe(direct)
  })
})
