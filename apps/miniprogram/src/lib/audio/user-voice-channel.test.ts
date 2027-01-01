import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  stopAudio: vi.fn(),
  stopCues: vi.fn(),
  stopVoice: vi.fn(),
  setVoiceEndedHandler: vi.fn(),
  pauseWebAudio: vi.fn(),
  webAudioStatus: vi.fn(() => 'idle'),
}))

vi.mock('./play', () => ({
  stopAudio: mocks.stopAudio,
  stopCues: mocks.stopCues,
}))
vi.mock('./webaudio', () => ({
  webAudioAvailable: () => true,
  stopVoice: mocks.stopVoice,
  setVoiceEndedHandler: mocks.setVoiceEndedHandler,
  pauseWebAudio: mocks.pauseWebAudio,
  webAudioStatus: mocks.webAudioStatus,
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.webAudioStatus.mockReturnValue('idle')
  vi.resetModules()
})

describe('用户录音通道 —— 内容音频互斥与代次', () => {
  it('⭐ 领取通道开始用户录音前：停旧用户录音、词音、提示音；标准音在播则暂停', async () => {
    mocks.webAudioStatus.mockReturnValue('playing')
    const { claimUserVoice } = await import('./user-voice-channel')
    claimUserVoice(7)
    expect(mocks.stopVoice).toHaveBeenCalledTimes(1)
    expect(mocks.stopAudio).toHaveBeenCalledTimes(1)
    expect(mocks.stopCues).toHaveBeenCalledTimes(1)
    expect(mocks.pauseWebAudio).toHaveBeenCalledTimes(1)
  })

  it('标准音未在播时不碰标准音状态，只停其它内容音', async () => {
    const { claimUserVoice } = await import('./user-voice-channel')
    claimUserVoice(7)
    expect(mocks.pauseWebAudio).not.toHaveBeenCalled()
    expect(mocks.stopAudio).toHaveBeenCalled()
    expect(mocks.stopCues).toHaveBeenCalled()
  })

  it('页面级 stopUserVoiceChannel 作废旧 token；旧持有者不再能停新播放', async () => {
    const { claimUserVoice, isUserVoiceOwner, releaseUserVoice, stopUserVoiceChannel } =
      await import('./user-voice-channel')
    const oldToken = claimUserVoice(1)
    stopUserVoiceChannel()
    expect(isUserVoiceOwner(1, oldToken)).toBe(false)
    const freshToken = claimUserVoice(2)
    expect(isUserVoiceOwner(2, freshToken)).toBe(true)
    expect(releaseUserVoice(1, oldToken)).toBe(false)
    expect(isUserVoiceOwner(2, freshToken)).toBe(true)
    expect(releaseUserVoice(2, freshToken)).toBe(true)
  })
})
