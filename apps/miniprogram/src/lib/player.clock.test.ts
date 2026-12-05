import { beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * ⭐⭐ **守：真机 `currentTime` 停住时，位置与响度仍然要推进**（用户 2026-12-05）。
 *
 * 真机实测：起播后底部三团光只抖一下就停。原因是部分机型
 * `InnerAudioContext.currentTime` 在起播后**不再增长** ——
 * 位置一停，逐词高亮与响度包络全冻住，而声音其实一直在放。
 *
 * 这里把播放器环境完整桩出来（`currentTime` 永远读 0），断言：
 *   · 位置靠**墙钟**继续推进；
 *   · `level` 随包络变化（不然光不会动）。
 */
let cur = 0
let paused = true
const handlers: Record<string, () => void> = {}

beforeAll(() => {
  vi.stubGlobal('wx', {
    getStorageSync: () => '',
    setStorageSync: () => undefined,
    removeStorageSync: () => undefined,
    createInnerAudioContext: () => ({
      src: '',
      duration: 8,
      buffered: 8,
      /** ⚠️ 永远返回 0：复刻"真机 currentTime 停住" */
      get currentTime() {
        return cur
      },
      set currentTime(v: number) {
        cur = v
      },
      get paused() {
        return paused
      },
      onTimeUpdate: () => undefined,
      offTimeUpdate: () => undefined,
      onPlay: (f: () => void) => {
        handlers.play = f
      },
      offPlay: () => undefined,
      onEnded: () => undefined,
      offEnded: () => undefined,
      onError: () => undefined,
      offError: () => undefined,
      onCanplay: (f: () => void) => {
        handlers.can = f
      },
      offCanplay: () => undefined,
      onWaiting: () => undefined,
      offWaiting: () => undefined,
      onPause: () => undefined,
      offPause: () => undefined,
      play: () => {
        paused = false
        setTimeout(() => {
          handlers.can?.()
          handlers.play?.()
        }, 5)
      },
      pause: () => {
        paused = true
      },
      stop: () => {
        paused = true
      },
      destroy: () => undefined,
      seek: () => undefined,
    }),
    downloadFile: (o: { fail?: (e: unknown) => void }) => o.fail?.({ errMsg: 'stub' }),
  })
})

describe('播放器位置时钟 —— currentTime 停住也要走', () => {
  it('⭐ 位置推进、响度在变（否则真机上光只抖一下）', async () => {
    const player = await import('./player')
    const seen: { pos: number; lv: number }[] = []
    player.subscribePlayer((s) => seen.push({ pos: s.positionMs, lv: s.level }))

    await player.playTrack({
      articleId: 'probe',
      src: 'http://localhost:8899/media/x.mp3',
      starts: null,
      words: 5,
      durationMs: 4000,
      levels: [0.1, 0.9, 0.3, 0.7, 0.2, 0.8],
      frameMs: 100,
    })
    await new Promise((r) => setTimeout(r, 500))

    const positions = seen.map((x) => x.pos)
    expect(new Set(positions).size, '位置必须推进（墙钟兜底）').toBeGreaterThan(1)
    expect(Math.max(...positions), '500ms 内应推进到 300ms 以上').toBeGreaterThan(300)

    const levels = new Set(seen.map((x) => x.lv))
    expect(levels.size, '响度必须有变化').toBeGreaterThan(2)
  })
})
