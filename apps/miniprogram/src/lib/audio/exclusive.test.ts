import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  stopAudio: vi.fn(),
  stopCues: vi.fn(),
  stopUserVoiceChannel: vi.fn(),
}))

vi.mock('./play', () => ({
  stopAudio: mocks.stopAudio,
  stopCues: mocks.stopCues,
}))
vi.mock('./user-voice-channel', () => ({
  stopUserVoiceChannel: mocks.stopUserVoiceChannel,
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('stopVoiceAndWordAudio —— 内容音频统一让路', () => {
  it('⭐ 同时停用户录音通道（含作废在途）、词/词典音与提示音', async () => {
    const { stopVoiceAndWordAudio } = await import('./exclusive')
    stopVoiceAndWordAudio()
    expect(mocks.stopUserVoiceChannel).toHaveBeenCalledTimes(1)
    expect(mocks.stopAudio).toHaveBeenCalledTimes(1)
    expect(mocks.stopCues).toHaveBeenCalledTimes(1)
  })
})
