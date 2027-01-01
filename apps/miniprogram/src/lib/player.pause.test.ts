import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⚠️ 这条测试盯的是一个**切换窗口后必现**的 bug（用户 2026-12-06）：
 *    "切屏回来点继续播放，逐词跟随失效"。
 *    根因：暂停期间位置时钟（墙钟兜底）没冻住，恢复第一帧把**暂停了多久**
 *    算成了播放进度 ⇒ 位置直接冲到句尾。
 */

vi.mock('./audio/play', () => ({
  playAudioUrl: () => Promise.resolve(),
  pauseAudio: () => undefined,
  resumeAudio: () => undefined,
  stopAudio: () => undefined,
  stopCues: () => undefined,
  playbackTime: () => 0,
  currentAudioDuration: () => 0,
  isAudioPlaying: () => true,
}))

import * as player from './player'

describe('player · 暂停/恢复的位置时钟', () => {
  beforeEach(() => {
    vi.useRealTimers()
    player.stop()
  })

  it('⭐ 暂停一段时间后恢复：位置**不**应该把暂停时长算进去', async () => {
    await player.playTrack({
      articleId: 'a1',
      src: 'x.mp3',
      starts: [0, 1000, 2000],
      words: 3,
      durationMs: 3000,
      levels: [],
      frameMs: 0,
    })
    /** 让它跑一小会儿（ticker 50ms 一跳） */
    await new Promise((r) => setTimeout(r, 200))
    const before = player.playerState().positionMs
    player.pause('auto')
    const pausedAt = player.playerState().positionMs
    expect(pausedAt).toBeLessThan(600)

    /** 模拟"切后台 2 秒" */
    await new Promise((r) => setTimeout(r, 2000))
    player.resumeByUser()
    const resumedAt = player.playerState().positionMs

    /** 恢复那一刻的位置必须 ≈ 暂停时的位置（允许 ticker 的一两跳），而不是 +2000ms */
    expect(Math.abs(resumedAt - pausedAt)).toBeLessThan(120)
    expect(resumedAt).toBeLessThan(before + 400)
  })
})
