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
  loop?: boolean
}

function makeFakeCtx() {
  const state = {
    currentTime: 0,
    sources: [] as FakeSource[],
    decodeCount: 0,
    gainValue: 1,
    /** 底层 WebAudioContext.state（模拟真机被挂起） */
    ctxState: 'running' as string,
    resumeCalls: 0,
  }
  const ctx = {
    get currentTime() {
      return state.currentTime
    },
    get state() {
      return state.ctxState
    },
    resume: async () => {
      state.resumeCalls += 1
      state.ctxState = 'running'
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

  it('⭐ context 被挂起（suspended）⇒ 起播前先 resume，再用恢复后的时钟起播', async () => {
    fake.state.ctxState = 'suspended'
    await mod.playWebAudio('/tmp/a.mp3', 0)
    expect(fake.state.resumeCalls).toBe(1)
    expect(fake.state.ctxState).toBe('running')
    expect(fake.state.sources.length).toBe(1)
    expect(mod.webAudioStatus()).toBe('playing')
    expect(mod.webAudioDiag().state).toBe('running')
  })

  it('⭐ 短音效走同一个 WebAudioContext：可与标准音混播，不碰标准音的状态/位置', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    fake.state.currentTime = 0.5
    expect(mod.elapsedMs()).toBe(500)
    const done = mod.playWebAudioCue('/assets/match.wav', { volume: 0.5 })
    await new Promise((r) => setTimeout(r, 0))
    /** 标准音一个 source + 音效一个 source；标准音状态/位置纹丝不动 */
    expect(fake.state.sources.length).toBe(2)
    expect(fake.state.sources[1]?.started).not.toBeNull()
    expect(mod.webAudioStatus()).toBe('playing')
    expect(mod.elapsedMs()).toBe(500)
    expect(mod.webAudioDiag().cueActive).toBe(1)
    /** 音效自然播完：done resolve、cueActive 归零，标准音继续 */
    fake.state.sources[1]?.onended?.()
    await done
    expect(mod.webAudioDiag().cueActive).toBe(0)
    expect(mod.webAudioStatus()).toBe('playing')
  })

  it('⭐ 播音效前若 context 挂起也会 resume（音效不能哑火）', async () => {
    fake.state.ctxState = 'suspended'
    const done = mod.playWebAudioCue('/assets/trophy.wav', { volume: 0.55 })
    await new Promise((r) => setTimeout(r, 0))
    expect(fake.state.resumeCalls).toBe(1)
    expect(fake.state.sources.length).toBe(1)
    fake.state.sources[0]?.onended?.()
    await done
  })

  it('⭐ preloadWebAudioCues 预解码只做一次；stopWebAudioCues 停音效但不碰标准音', async () => {
    mod.preloadWebAudioCues(['/assets/match.wav', '/assets/match.wav'])
    await new Promise((r) => setTimeout(r, 0))
    expect(fake.state.decodeCount).toBe(1)
    await mod.playWebAudio('/tmp/a.mp3', 0)
    const done = mod.playWebAudioCue('/assets/match.wav')
    await new Promise((r) => setTimeout(r, 0))
    /** /tmp/a.mp3 解码一次 + match.wav 预解码一次（播放复用缓存） */
    expect(fake.state.decodeCount).toBe(2)
    const cueSource = fake.state.sources[1]
    mod.stopWebAudioCues()
    await done
    expect(cueSource?.stopped).toBe(true)
    expect(mod.webAudioStatus()).toBe('playing')
    expect(mod.webAudioDiag().cueActive).toBe(0)
  })

  it('⭐ 背景乐循环通道：loop=true、从 fromMs 起、位置由音频时钟推进；不碰标准音', async () => {
    await mod.playWebAudioLoop('/assets/radio-loop.mp3', 0)
    expect(mod.webAudioLoopStatus()).toBe('playing')
    expect(fake.state.sources.length).toBe(1)
    expect(fake.state.sources[0]?.loop).toBe(true)
    expect(fake.state.sources[0]?.started?.offset).toBe(0)
    fake.state.currentTime = 1.25
    expect(mod.webAudioLoopElapsedMs()).toBe(1250)
    expect(mod.webAudioLoopDurationMs()).toBe(3000)

    /** 标准音与循环各走各的：开始标准音不会停掉循环 */
    await mod.playWebAudio('/tmp/a.mp3', 0)
    expect(mod.webAudioStatus()).toBe('playing')
    expect(mod.webAudioLoopStatus()).toBe('playing')
    expect(mod.webAudioLoopElapsedMs()).toBe(1250)
  })

  it('⭐ 背景乐 fromMs 取模到循环内；停掉只停循环，标准音照旧', async () => {
    await mod.playWebAudio('/tmp/a.mp3', 0)
    await mod.playWebAudioLoop('/assets/radio-loop.mp3', 4000) // 3 秒循环 → 1000
    const loopSource = fake.state.sources[1]
    expect(loopSource?.started?.offset).toBe(1)
    expect(mod.webAudioLoopElapsedMs()).toBe(1000)

    mod.stopWebAudioLoop()
    expect(loopSource?.stopped).toBe(true)
    expect(mod.webAudioLoopStatus()).toBe('idle')
    expect(mod.webAudioLoopElapsedMs()).toBe(0)
    expect(mod.webAudioStatus()).toBe('playing')
  })

  it('⭐ 背景乐音量是独立的 gain；没起播先设也作数（起播用它）', async () => {
    mod.setWebAudioLoopVolume(0.12)
    await mod.playWebAudioLoop('/assets/radio-loop.mp3', 0)
    expect(fake.state.gainValue).toBe(0.12)
    mod.setWebAudioLoopVolume(0.03)
    expect(fake.state.gainValue).toBe(0.03)
  })

  it('⭐ 解码途中被 stop：回来不许再起播（代次守卫）', async () => {
    const pending: { finish?: () => void } = {}
    fake.ctx.decodeAudioData = ((_data: ArrayBuffer, ok: (b: { duration: number }) => void) => {
      pending.finish = () => ok({ duration: 3 })
    }) as typeof fake.ctx.decodeAudioData
    const p = mod.playWebAudioLoop('/assets/radio-loop.mp3', 0)
    mod.stopWebAudioLoop()
    /** 让读文件那条 Promise 链走到 decodeAudioData，再放行解码 */
    await new Promise((r) => setTimeout(r, 0))
    pending.finish?.()
    await p
    expect(mod.webAudioLoopStatus()).toBe('idle')
    expect(fake.state.sources.length).toBe(0)
  })
})
