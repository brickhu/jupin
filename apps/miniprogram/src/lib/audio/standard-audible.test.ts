import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { standardAudioAudible } from './standard-audible'

const probe = (over: Partial<Parameters<typeof standardAudioAudible>[0]> = {}) => ({
  webAudioAvailable: () => true,
  webAudioStatus: () => 'paused',
  legacyPlaying: () => false,
  ...over,
})

describe('standardAudioAudible —— 只有这一句的标准音算数', () => {
  it('⭐ WebAudio 路径：标准音 paused 时，InnerAudioContext 在播单词音也不能算在播', () => {
    expect(
      standardAudioAudible(
        probe({ webAudioStatus: () => 'paused', legacyPlaying: () => true }),
      ),
    ).toBe(false)
  })

  it('WebAudio 路径：WebAudio 自己在播 → true（状态机说 paused 的兜底仍生效）', () => {
    expect(
      standardAudioAudible(
        probe({ webAudioStatus: () => 'playing', legacyPlaying: () => false }),
      ),
    ).toBe(true)
  })

  it('旧基础库没有 WebAudio：才回退 InnerAudioContext', () => {
    expect(
      standardAudioAudible(
        probe({ webAudioAvailable: () => false, legacyPlaying: () => true }),
      ),
    ).toBe(true)
    expect(
      standardAudioAudible(
        probe({ webAudioAvailable: () => false, legacyPlaying: () => false }),
      ),
    ).toBe(false)
  })

  it('探测抛错 → false（不能让采样器挂掉）', () => {
    expect(
      standardAudioAudible(
        probe({
          webAudioAvailable: () => {
            throw new Error('boom')
          },
        }),
      ),
    ).toBe(false)
  })

  it('player 采样器接入的是这个判据（不再把两个音源取或）', () => {
    const src = readFileSync(
      fileURLToPath(new URL('../../components/player/player.ts', import.meta.url)),
      'utf-8',
    )
    expect(src).toContain('standardAudioAudible({')
    expect(src).toContain('legacyPlaying: isAudioPlaying')
    expect(src).not.toContain("isAudioPlaying() || webAudioStatus() === 'playing'")
  })
})
