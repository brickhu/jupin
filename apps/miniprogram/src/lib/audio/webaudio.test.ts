import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * WebAudio 播放内核的单测。
 *
 * ⚠️ 这里用**假上下文**驱动：`currentTime` 可控、`createBufferSource` 记录 `start(when, offset)`。
 *    真机上的时钟行为在真机验证，这里只保证"契约"：
 *    位置单调、暂停冻结、继续续上、换句从 0、解码只做一次。
 */

interface FakeSource {
  buffer: { duration: number } | null
  onended: (() => void) | null
  connect: (n: unknown) => void
  start: (when?: number, offset?: number) => void
  stop: () => void
  started: { when?: number; offset?: number } | null
  stopped: boolean
}

function makeFakeCtx() {
  const state = {
    currentTime: 0,
    sources: [] as FakeSource[],
    decodeCount: 0,
    gainValue: 1,
  }
  const ctx = {
    get currentTime() {
      return state.currentTime
    },
    destination: {},
    decodeAudioData: (data: ArrayBuffer, ok: (b: { duration: number }) => void) => {
      state.decodeCount += 1
      /** 每个假 buffer 固定 3 秒 */
      ok({ duration: 3 })
      void data
    },
    createGain: () => ({
      gain: {
        get value() {
          return state.gainValue
        },
        set value(v: number) {
          state.gainValue = v
        },
      },
      connect: () => undefined,
    }),
    createBufferSource: (): FakeSource => {
      const s: FakeSource = {
        buffer: null,
        onended: null,
        connect: () => undefined,
        start: (when?: number, offset?: number) => {
          s.started = { when, offset }
        },
        stop: () => {
          s.stopped = true
        },
        started: null,
        stopped: false,
      }
      state.sources.push(s)
      return s
    },
  }
  return { ctx, state }
}

/** 读取本地文件用的假 fs */
function installWx(fake: ReturnType<typeof makeFakeCtx>): void {
  ;(globalThis as unknown as { wx: unknown }).wx = {
    createWebAudioContext: () => fake.ctx,
    getFileSystemManager: () => ({
      readFile: (o: { success: (r: { data: ArrayBuffer }) => void }) => {
        o.success({ data: new ArrayBuffer(8) })
      },
    }),
    request: (o: { success: (r: { data: ArrayBuffer }) => void }) => {
      o.success({ data: new ArrayBuffer(8) })
    },
  }
}

describe('webaudio 播放内核', () => {
  let mod: typeof import('./webaudio')
  let fake: ReturnType<typeof makeFakeCtx>

  beforeEach(async () => {
    vi.resetModules()
    fake = makeFakeCtx()
    installWx(fake)
    mod = await import('./webaudio')
    mod.__setAudioCtxFactory(() => fake.ctx as unknown as Parameters<typeof mod.__setAudioCtxFactory>[0] extends (() => infer R) | null ? R : never)
    mod.__clearWebAudioCache()
    mod.stopWebAudio()
  })

  it('⭐ 播放位置由音频时钟推进（不依赖任何回调）', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    expect(mod.webAudioStatus()).toBe('playing')
    fake.state.currentTime = 0.42
    expect(mod.elapsedMs()).toBe(420)
    fake.state.currentTime = 1.0
    expect(mod.elapsedMs()).toBe(1000)
  })

  it('⭐ 每次播放都是新的 source（换句天然从 0 开始）', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    fake.state.currentTime = 0.5
    await mod.playWebAudio('/tmp/b.mp3', 0)
    /** 新 source 的 start 偏移必须是 0，位置从 0 重新算 */
    expect(fake.state.sources[1]?.started?.offset).toBe(0)
    expect(mod.elapsedMs()).toBe(0)
  })

  it('⭐ 暂停冻结、继续从冻结位置续上', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    fake.state.currentTime = 0.8
    mod.pauseWebAudio()
    expect(mod.webAudioStatus()).toBe('paused')
    /** 暂停期间音频时钟继续走，但位置必须冻结 */
    fake.state.currentTime = 5
    expect(mod.elapsedMs()).toBe(800)
    await mod.resumeWebAudio()
    const last = fake.state.sources[fake.state.sources.length - 1]
    expect(last?.started?.offset).toBeCloseTo(0.8, 3)
    fake.state.currentTime = 5.2
    expect(mod.elapsedMs()).toBeCloseTo(1000, 0)
  })

  it('⭐ 同一句只解码一次（缓存），换句才重新解码', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    await mod.playWebAudio('/tmp/a.mp3', 0)
    expect(fake.state.decodeCount).toBe(1)
    await mod.playWebAudio('/tmp/b.mp3', 0)
    expect(fake.state.decodeCount).toBe(2)
  })

  it('⭐ 自然播完 ⇒ 位置归零并回调一次；stop 不触发回调', async () => {
    const ended = vi.fn()
    mod.setWebAudioEndedHandler(ended)
    await mod.playWebAudio('/tmp/a.mp3', 0)
    /** 模拟引擎自然播完 */
    fake.state.sources[0]?.onended?.()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(mod.webAudioStatus()).toBe('idle')

    await mod.playWebAudio('/tmp/a.mp3', 0)
    mod.stopWebAudio()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(mod.elapsedMs()).toBe(0)
  })
})
