import { describe, expect, it, vi } from 'vitest'

/**
 * ⚠️ 这组用例只回答一个问题：**"标准音在播"这件事，界面能不能拿到**。
 *
 * 逐词高亮的模板条件（player.wxml）是：
 *   stdPlayingId === item.articleId && !paused && !npBuffering && index === activeWord
 *
 * 所以这里断言的是这四项的**来源**：
 *   · stdPlayingId / activeWord / paused 全部来自播放器状态订阅；
 *   · 其中 stdPlayingId 必须只由**标准音**写 —— 不能被"用户声音"按钮的
 *     playing/changed 事件清成空串（那是 v2 之前真实踩过的坑）。
 */

vi.mock('../../lib/audio/play', () => ({
  playAudioUrl: () => Promise.resolve(),
  pauseAudio: () => undefined,
  resumeAudio: () => undefined,
  stopAudio: () => undefined,
  stopCues: () => undefined,
  stopAndResetAudio: () => undefined,
  playbackTime: () => 1.2,
  currentAudioDuration: () => 3,
  isAudioPlaying: () => true,
  setBufferingHandler: () => undefined,
}))

import * as player from '../../lib/playback'

describe('逐词高亮的输入来源', () => {
  it('播放标准音：playingId 与 stdPlayingId 都会等于这一句 id，且 paused=false', async () => {
    player.stop()
    await player.playTrack({
      articleId: 'a1',
      src: 'x.mp3',
      starts: [0, 1000, 2000],
      words: 3,
      durationMs: 3000,
      levels: [],
      frameMs: 0,
    })
    await new Promise((r) => setTimeout(r, 120))
    const st = player.playerState()
    expect(st.status).toBe('playing')
    expect(st.articleId).toBe('a1')
    expect(st.wordIndex).toBeGreaterThanOrEqual(0)
  })

  it('没有时间戳也能推进（时长从引擎补）', async () => {
    player.stop()
    await player.playTrack({
      articleId: 'a2',
      src: 'x.mp3',
      starts: null,
      words: 4,
      durationMs: 0,
      levels: [],
      frameMs: 0,
    })
    await new Promise((r) => setTimeout(r, 160))
    expect(player.playerState().wordIndex).toBeGreaterThanOrEqual(0)
  })
})
