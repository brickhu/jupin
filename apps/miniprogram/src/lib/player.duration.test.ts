import { describe, expect, it, vi } from 'vitest'

/**
 * ⚠️ 回归：调用方传 durationMs=0（取音那刻时长未就绪）+ 没有遍词时间戳时，
 *    高亮必须靠"引擎补到的时长"等分推进，而不是永远停在 -1。
 */
vi.mock('./audio/play', () => ({
  playAudioUrl: () => Promise.resolve(),
  pauseAudio: () => undefined,
  resumeAudio: () => undefined,
  stopAudio: () => undefined,
  stopCues: () => undefined,
  playbackTime: () => 1.5,
  currentAudioDuration: () => 3,
  isAudioPlaying: () => true,
}))

import * as player from './player'

describe('player · 没有时间戳时的逐词推进', () => {
  it('durationMs=0 ⇒ 从引擎学到时长后仍能推进词下标', async () => {
    player.stop()
    await player.playTrack({
      articleId: 'a1',
      src: 'x.mp3',
      starts: null,
      words: 3,
      durationMs: 0,
      levels: [],
      frameMs: 0,
    })
    await new Promise((r) => setTimeout(r, 180))
    const st = player.playerState()
    expect(st.positionMs).toBeGreaterThan(0)
    expect(st.wordIndex).toBeGreaterThanOrEqual(0)
  })
})
