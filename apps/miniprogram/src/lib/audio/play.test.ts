import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cloud-file', () => ({ resolveCloudFileUrl: vi.fn() }))

/**
 * ⚠️⚠️ **这一组守的是一个反复出现的真机 bug** ✗：
 *    用户点"开始朗读"时，正在试听的音频**没有被停掉**，
 *    于是一边从喇叭出声、一边被麦克风录进这一遍朗读。
 *
 *    根因是 `playAudioUrl` 的**异步窗口** ✓：它设了 `src` 之后要
 *    **等 `onCanplay` 才 `play()`**（某些机型 src 没就绪就 play 会被静默忽略）。
 *    而 `stopAudio()` 只 `stop()`，**不摘那个已挂上的 `onCanplay` 回调** ✗
 *    ⇒ src 一就绪，它照样播出来 ✓
 *
 *    ⭐ 解法是**代次**：`stopAudio()` 把代次 +1，回调里对不上号就不出声 ✓
 */

/** 一个够用的 InnerAudioContext 假件：手动触发 canplay / play */
function fakeCtx() {
  const handlers: Record<string, Array<() => void>> = {}
  const ctx = {
    src: '',
    stop: vi.fn(),
    play: vi.fn(),
    onCanplay: (fn: () => void) => void (handlers.canplay ??= []).push(fn),
    onPlay: (fn: () => void) => void (handlers.play ??= []).push(fn),
    onError: (fn: () => void) => void (handlers.error ??= []).push(fn),
    onEnded: (fn: () => void) => void (handlers.ended ??= []).push(fn),
    offCanplay: () => void (handlers.canplay = []),
    offPlay: () => void (handlers.play = []),
    offError: () => void (handlers.error = []),
    offEnded: () => void (handlers.ended = []),
    seek: vi.fn(),
    /** ⭐ 测试用：模拟"取音完成、可以播了" */
    fireCanplay: () => {
      for (const f of handlers.canplay ?? []) f()
    },
  }
  return ctx
}

let ctx: ReturnType<typeof fakeCtx>

beforeEach(() => {
  vi.resetModules()
  ctx = fakeCtx()
  ;(globalThis as unknown as { wx: unknown }).wx = {
    createInnerAudioContext: () => ctx,
  }
})

describe('playAudioUrl 的代次守卫 —— 停掉之后不许再出声', () => {
  it('⭐ 取音期间被停掉 ⇒ canplay 来了也不播（这就是用户报的那个 bug）', async () => {
    const { playAudioUrl, stopAudio } = await import('./play')
    // ⭐ 点了试听：设了 src，但还没 canplay
    void playAudioUrl('https://x/a.mp3', '试听')
    // ⭐ 用户这时点了"开始朗读" ⇒ stopAudio
    stopAudio()
    // ⭐ 取音完成 —— 旧实现会在这里播出来
    ctx.fireCanplay()
    expect(ctx.play).not.toHaveBeenCalled()
  })

  it('⚠️ 反面对照：没被停掉时，canplay 来了【要】播（别把正常路径堵死）', async () => {
    const { playAudioUrl } = await import('./play')
    void playAudioUrl('https://x/a.mp3', '试听')
    ctx.fireCanplay()
    expect(ctx.play).toHaveBeenCalledTimes(1)
  })

  it('⭐ canplay 重入（play 又触发 canplay）只起播一次，不会爆栈', async () => {
    const { playAudioUrl } = await import('./play')
    // ⚠️ 短音频上实测过：play() 会同步再抛一次 canplay
    ctx.play = vi.fn(() => {
      ctx.fireCanplay()
    })
    void playAudioUrl('https://x/a.mp3', '试听')
    ctx.fireCanplay()
    expect(ctx.play).toHaveBeenCalledTimes(1)
  })

  it('⭐ stopAudio 之后【新】的一次播放不受影响', async () => {
    const { playAudioUrl, stopAudio } = await import('./play')
    stopAudio() // ⭐ 先停一次（代次 +1）
    void playAudioUrl('https://x/b.mp3', '标准音')
    ctx.fireCanplay()
    expect(ctx.play).toHaveBeenCalledTimes(1)
  })

  it('stopAudio 会 stop 掉播放器', async () => {
    const { playAudioUrl, stopAudio } = await import('./play')
    void playAudioUrl('https://x/a.mp3', '试听')
    stopAudio()
    expect(ctx.stop).toHaveBeenCalled()
  })

  it('⭐ 云地址换址期间被停掉 ⇒ 地址回来也不能重新起播', async () => {
    const cloud = await import('../cloud-file')
    const { playAudioUrl, stopAudio } = await import('./play')
    let release!: (url: string) => void
    vi.mocked(cloud.resolveCloudFileUrl).mockReturnValue(
      new Promise<string>((resolve) => {
        release = resolve
      }),
    )
    const pending = playAudioUrl('cloud://env/a.mp3', '试听')
    stopAudio()
    release('https://x/a.mp3')
    await pending
    ctx.fireCanplay()
    expect(ctx.play).not.toHaveBeenCalled()
  })
})

describe('stopCues —— 提示音也得停', () => {
  it('⭐ 所有音效播放器都被 stop（stopAudio 管不到它们）', async () => {
    const { playBeep, stopCues } = await import('./play')
    // ⚠️ 音效是**包内资源**，play.ts 内部自己拼路径，这里只管它建了播放器
    playBeep()
    stopCues()
    expect(ctx.stop).toHaveBeenCalled()
  })
})

/**
 * ⭐⭐ 提示音默认走同一个 WebAudioContext（不再用 InnerAudioContext 抢音频会话）。
 *    真机反馈：flash 音效一响，首页 player 的 WebAudio 就哑了 / 被挂起。
 *    ⇒ 默认路径用 WebAudio cue；InnerAudioContext 只作老基础库 / 解码失败的兜底。
 */
function installWebCueWx(opts: { decodeOk?: boolean } = {}) {
  const state = {
    decodeOk: opts.decodeOk !== false,
    decoded: 0,
    resumed: 0,
    sources: [] as Array<{
      buffer: { duration: number } | null
      onended: (() => void) | null
      connect: (n: unknown) => void
      start: (when?: number, offset?: number) => void
      stop: () => void
      started: boolean
      stopped: boolean
    }>,
  }
  const webCtx = {
    state: 'running' as string,
    currentTime: 0,
    destination: {},
    resume: async () => {
      state.resumed += 1
      webCtx.state = 'running'
    },
    decodeAudioData: (
      _data: ArrayBuffer,
      ok: (b: { duration: number }) => void,
      fail: (e: unknown) => void,
    ) => {
      state.decoded += 1
      if (state.decodeOk) ok({ duration: 0.2 })
      else fail(new Error('wav decode unsupported'))
    },
    createGain: () => ({ gain: { value: 1 }, connect: () => undefined }),
    createBufferSource: () => {
      const s = {
        buffer: null as { duration: number } | null,
        onended: null as (() => void) | null,
        connect: () => undefined,
        start: () => {
          s.started = true
        },
        stop: () => {
          s.stopped = true
        },
        started: false,
        stopped: false,
      }
      state.sources.push(s)
      return s
    },
  }
  const innerContexts: Array<ReturnType<typeof fakeCtx>> = []
  ;(globalThis as unknown as { wx: unknown }).wx = {
    createWebAudioContext: () => webCtx,
    getFileSystemManager: () => ({
      readFile: (o: { success: (r: { data: ArrayBuffer }) => void }) => {
        o.success({ data: new ArrayBuffer(8) })
      },
    }),
    createInnerAudioContext: () => {
      const c = fakeCtx()
      innerContexts.push(c)
      return c
    },
  }
  return { state, webCtx, innerContexts }
}

describe('提示音默认走 WebAudioContext（不碰 InnerAudioContext）', () => {
  it('⭐ warmCues 预解码 + playSound 走 WebAudio：不创建/不 play InnerAudioContext', async () => {
    const env = installWebCueWx()
    const { warmCues, playSound } = await import('./play')
    warmCues()
    await new Promise((r) => setTimeout(r, 0))
    /** 16 个主包音频（6 个提示音 + 10 条出分音效）全部预解码；没建任何 InnerAudioContext */
    expect(env.state.decoded).toBe(16)
    expect(env.innerContexts.length).toBe(0)
    playSound('/subpackages/flashies/assets/trophy.mp3')
    await new Promise((r) => setTimeout(r, 0))
    expect(env.state.sources.length).toBe(1)
    expect(env.state.sources[0]?.started).toBe(true)
    expect(env.innerContexts.length).toBe(0)
    env.state.sources[0]?.onended?.()
  })

  it('⭐ WebAudio context 被挂起时：标准音与音效起播前都会 resume', async () => {
    const env = installWebCueWx()
    env.webCtx.state = 'suspended'
    const { playSound } = await import('./play')
    const W = await import('./webaudio')
    await W.playWebAudio('/tmp/a.mp3', 0)
    expect(env.state.resumed).toBe(1)
    expect(env.webCtx.state).toBe('running')
    env.webCtx.state = 'suspended'
    playSound('/subpackages/flashies/assets/match.mp3')
    await new Promise((r) => setTimeout(r, 0))
    expect(env.state.resumed).toBe(2)
    expect(env.webCtx.state).toBe('running')
  })

  it('⭐ 音效解码失败才回退 InnerAudioContext 兜底（playBeep 仍能响完）', async () => {
    const env = installWebCueWx({ decodeOk: false })
    const { playBeep } = await import('./play')
    const done = playBeep()
    await new Promise((r) => setTimeout(r, 0))
    expect(env.state.sources.length).toBe(0)
    expect(env.innerContexts.length).toBe(1)
    expect(env.innerContexts[0]?.play).toHaveBeenCalled()
    env.innerContexts[0]?.fireCanplay()
    await done
  })

  it('⭐ stopCues 也停 WebAudio 音效源（默认路径）', async () => {
    const env = installWebCueWx()
    const { playSound, stopCues } = await import('./play')
    playSound('/subpackages/flashies/assets/match.mp3')
    await new Promise((r) => setTimeout(r, 0))
    expect(env.state.sources.length).toBe(1)
    stopCues()
    expect(env.state.sources[0]?.stopped).toBe(true)
    expect(env.innerContexts.length).toBe(0)
  })
})
