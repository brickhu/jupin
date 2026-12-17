import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 首页背景乐电台（B306）的状态机单测。
 * 底层 WebAudio 循环通道用假模块替代 —— 这里只盯「什么时候该响、什么时候该停、压多低」。
 */

const h = vi.hoisted(() => {
  const state = {
    loopStatus: 'idle' as 'idle' | 'playing',
    durationMs: 24000,
    elapsed: 0,
    volume: 0,
    playCalls: [] as Array<{ src: string; fromMs: number }>,
    stopCalls: 0,
    standardStatus: 'idle' as string,
    voiceStatus: 'idle' as string,
    cueActive: false,
    innerPlaying: false,
    failNextPlay: false,
    ctxState: 'running' as string,
  }
  return { state }
})

vi.mock('./webaudio', () => ({
  webAudioLoopStatus: () => h.state.loopStatus,
  webAudioLoopDurationMs: () => h.state.durationMs,
  webAudioLoopElapsedMs: () => (h.state.loopStatus === 'playing' ? h.state.elapsed : 0),
  playWebAudioLoop: vi.fn(async (src: string, fromMs = 0) => {
    if (h.state.loopStatus === 'playing') throw new Error('另一个循环已经在放')
    if (h.state.failNextPlay) {
      h.state.failNextPlay = false
      throw new Error('解码失败')
    }
    h.state.loopStatus = 'playing'
    h.state.elapsed = fromMs
    h.state.playCalls.push({ src, fromMs })
  }),
  stopWebAudioLoop: vi.fn(() => {
    h.state.stopCalls += 1
    h.state.loopStatus = 'idle'
    h.state.elapsed = 0
  }),
  setWebAudioLoopVolume: vi.fn((v: number) => {
    h.state.volume = v
  }),
  webAudioStatus: () => h.state.standardStatus,
  voicePlayerStatus: () => h.state.voiceStatus,
  hasActiveWebAudioCues: () => h.state.cueActive,
  webAudioDiag: () => ({ state: h.state.ctxState }),
}))

vi.mock('./play', () => ({
  isAudioPlaying: () => h.state.innerPlaying,
}))

/** 清一次事件循环的微任务（起播是 async：await 解码 → 挂牌） */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
  await Promise.resolve()
}

let storage: Record<string, unknown>
let radio: typeof import('./radio')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  storage = {}
  h.state.loopStatus = 'idle'
  h.state.durationMs = 24000
  h.state.elapsed = 0
  h.state.volume = 0
  h.state.playCalls = []
  h.state.stopCalls = 0
  h.state.standardStatus = 'idle'
  h.state.voiceStatus = 'idle'
  h.state.cueActive = false
  h.state.innerPlaying = false
  h.state.failNextPlay = false
  h.state.ctxState = 'running'
  ;(globalThis as unknown as { wx: unknown }).wx = {
    getStorageSync: (key: string) => storage[key] ?? '',
    setStorageSync: (key: string, value: unknown) => {
      storage[key] = value
    },
  }
  radio = await import('./radio')
})

afterEach(() => {
  vi.useRealTimers()
})

describe('背景乐电台 · 开关与场景', () => {
  it('默认开：进入首页才开始放，没进首页前一声不响', async () => {
    expect(radio.radioIsOn()).toBe(true)
    expect(h.state.playCalls.length).toBe(0)
    radio.radioEnterFeed()
    await flush()
    expect(h.state.playCalls.length).toBe(1)
    expect(h.state.playCalls[0]?.src).toBe(radio.RADIO_SRC)
    expect(h.state.playCalls[0]?.fromMs).toBe(0)
    expect(h.state.loopStatus).toBe('playing')
  })

  it('开关只翻电台自己的播放 / 暂停，并把选择记在本机', async () => {
    radio.radioEnterFeed()
    await flush()
    h.state.elapsed = 7000

    expect(radio.radioToggle()).toBe(false)
    expect(storage['jushuo.radio.on']).toBe('0')
    expect(h.state.loopStatus).toBe('idle')
    /** 停之前记下位置 */
    expect(h.state.playCalls.length).toBe(1)

    expect(radio.radioToggle()).toBe(true)
    await flush()
    expect(h.state.playCalls.length).toBe(2)
    expect(h.state.playCalls[1]?.fromMs).toBe(7000)
    expect(storage['jushuo.radio.on']).toBe('1')
  })

  it('上次点过关：本次进来默认不开，不自动播', async () => {
    storage['jushuo.radio.on'] = '0'
    vi.resetModules()
    radio = await import('./radio')
    radio.radioEnterFeed()
    await flush()
    expect(radio.radioIsOn()).toBe(false)
    expect(h.state.playCalls.length).toBe(0)
    radio.radioToggle()
    await flush()
    expect(h.state.playCalls.length).toBe(1)
  })

  it('离开首页停；回来接着上次的位置（不从头来）', async () => {
    radio.radioEnterFeed()
    await flush()
    h.state.elapsed = 5000
    radio.radioLeaveFeed()
    expect(h.state.loopStatus).toBe('idle')
    radio.radioEnterFeed()
    await flush()
    expect(h.state.playCalls.length).toBe(2)
    expect(h.state.playCalls[1]?.fromMs).toBe(5000)
  })

  it('覆盖态停（录音不能入麦）；回浏览态继续；重复 state 不会重复起播', async () => {
    radio.radioEnterFeed()
    await flush()
    expect(h.state.playCalls.length).toBe(1)

    radio.radioSetBrowsing(true)
    radio.radioSetBrowsing(true)
    await flush()
    expect(h.state.playCalls.length).toBe(1)

    h.state.elapsed = 4000
    radio.radioSetBrowsing(false) // recording / recorded / checking / confirm
    expect(h.state.loopStatus).toBe('idle')
    radio.radioSetBrowsing(false)
    await flush()
    expect(h.state.playCalls.length).toBe(1)

    radio.radioSetBrowsing(true)
    await flush()
    expect(h.state.playCalls.length).toBe(2)
    expect(h.state.playCalls[1]?.fromMs).toBe(4000)
  })

  it('系统音频打断：停；打断结束后按电台自己的开关续上', async () => {
    radio.radioEnterFeed()
    await flush()
    h.state.elapsed = 3000
    radio.radioInterrupt()
    expect(h.state.loopStatus).toBe('idle')
    radio.radioResumeAfterInterrupt()
    await flush()
    expect(h.state.playCalls[1]?.fromMs).toBe(3000)
  })

  it('循环内位置取模：停的时候已过了一整圈，恢复从圈内当前位置开始', async () => {
    radio.radioEnterFeed()
    await flush()
    h.state.elapsed = 25000 // 24000 的循环 → 1000
    radio.radioToggle() // off
    radio.radioToggle() // on
    await flush()
    expect(h.state.playCalls[1]?.fromMs).toBe(1000)
  })

  it('起播失败：只自动重试（最多两次），失败期间开关状态不丢', async () => {
    h.state.failNextPlay = true
    radio.radioEnterFeed()
    await flush()
    expect(h.state.playCalls.length).toBe(0)
    await vi.advanceTimersByTimeAsync(600)
    await flush()
    expect(h.state.playCalls.length).toBe(1)
    expect(radio.radioIsOn()).toBe(true)
  })
})

describe('背景乐电台 · 让位（duck）：淡淡的淡出，不是一刀切', () => {
  it('标准音响起 → 淡出到 0（中间有过渡）；结束后淡入回基准音量', async () => {
    radio.radioEnterFeed()
    await flush()
    const base = h.state.volume
    expect(base).toBeGreaterThan(0)

    h.state.standardStatus = 'playing'
    radio.radioSyncVolume()
    /** 刚触发：还没走第一帧，仍在原音量 —— 不是立刻跳到 0 */
    expect(h.state.volume).toBe(base)

    await vi.advanceTimersByTimeAsync(120)
    const mid = h.state.volume
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(base)

    await vi.advanceTimersByTimeAsync(180) // 总计 300ms > 280ms 淡出时长
    expect(h.state.volume).toBe(0)

    /** 声音结束：轮询发现（或页面调 radioSyncVolume）→ 600ms 淡入，不是立刻回到基准 */
    h.state.standardStatus = 'idle'
    await vi.advanceTimersByTimeAsync(120)
    expect(h.state.volume).toBeGreaterThan(0)
    expect(h.state.volume).toBeLessThan(base)
    await vi.advanceTimersByTimeAsync(600)
    expect(h.state.volume).toBe(base)

    /** 反向也走轮询：别人开始响 → 自动淡出 */
    h.state.standardStatus = 'playing'
    await vi.advanceTimersByTimeAsync(120) // 轮询发现
    await vi.advanceTimersByTimeAsync(300) // 淡出走完
    expect(h.state.volume).toBe(0)
  })

  it('录音回放 / 提示音 / InnerAudio 词典发音，任一在响都要淡出，停了淡入', async () => {
    radio.radioEnterFeed()
    await flush()
    const base = h.state.volume
    const settleOut = async () => {
      radio.radioSyncVolume()
      await vi.advanceTimersByTimeAsync(300)
      expect(h.state.volume).toBe(0)
    }
    const settleIn = async () => {
      radio.radioSyncVolume()
      await vi.advanceTimersByTimeAsync(600)
      expect(h.state.volume).toBe(base)
    }

    h.state.voiceStatus = 'playing'
    await settleOut()
    h.state.voiceStatus = 'idle'
    await settleIn()

    h.state.cueActive = true
    await settleOut()
    h.state.cueActive = false
    await settleIn()

    h.state.innerPlaying = true
    await settleOut()
    h.state.innerPlaying = false
    await settleIn()
  })

  it('没在放时 radioSyncVolume 什么都不做（不会凭空起播）', async () => {
    radio.radioSyncVolume()
    await flush()
    expect(h.state.playCalls.length).toBe(0)
    expect(h.state.loopStatus).toBe('idle')
  })

  it('说话中离开再回来：仍按让位后的音量（0）起播，不把基准音量带回来', async () => {
    radio.radioEnterFeed()
    await flush()
    const base = h.state.volume
    h.state.standardStatus = 'playing'
    radio.radioSyncVolume()
    await vi.advanceTimersByTimeAsync(300)
    expect(h.state.volume).toBe(0)

    radio.radioLeaveFeed()
    radio.radioEnterFeed()
    await flush()
    expect(h.state.playCalls.length).toBe(2)
    expect(h.state.volume).toBe(0)

    h.state.standardStatus = 'idle'
    await vi.advanceTimersByTimeAsync(120)
    await vi.advanceTimersByTimeAsync(600)
    expect(h.state.volume).toBe(base)
  })

  it('WebAudioContext 被词典发音挂起：轮询发现后重起（起播会 ensureRunning 叫醒）', async () => {
    radio.radioEnterFeed()
    await flush()
    h.state.ctxState = 'suspended'
    h.state.elapsed = 2600
    await vi.advanceTimersByTimeAsync(120)
    await flush()
    expect(h.state.playCalls.length).toBe(2)
    expect(h.state.playCalls[1]?.fromMs).toBe(2600)
    h.state.ctxState = 'running'
  })
})
