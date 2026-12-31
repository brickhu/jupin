import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const WXML = read('./user-voice.wxml')

const mocks = vi.hoisted(() => ({
  fetchParticipationAudio: vi.fn(),
  fetchSubmissionAudio: vi.fn(),
  playVoice: vi.fn(),
  setVoiceEndedHandler: vi.fn(),
}))

vi.mock('../../lib/api/client', () => ({
  fetchParticipationAudio: mocks.fetchParticipationAudio,
  fetchSubmissionAudio: mocks.fetchSubmissionAudio,
}))

vi.mock('../../lib/audio/webaudio', () => ({
  webAudioAvailable: () => true,
  voiceElapsedMs: () => 0,
  voicePlayerStatus: () => 'idle',
  pauseVoice: vi.fn(),
  resumeVoice: vi.fn(async () => undefined),
  stopVoice: vi.fn(),
  setVoiceEndedHandler: mocks.setVoiceEndedHandler,
  playVoice: mocks.playVoice,
}))

vi.mock('../../lib/audio/play', () => ({
  playAudioUrl: vi.fn(),
  pauseAudio: vi.fn(),
  resumeAudio: vi.fn(),
  stopAudio: vi.fn(),
  playbackTime: () => 0,
}))

const events: { name: string; detail: unknown }[] = []
let cfg: Record<string, unknown> | null = null

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function mount(props: Record<string, unknown> = {}): Record<string, unknown> {
  const def = cfg as unknown as {
    properties: Record<string, { value?: unknown }>
    data: Record<string, unknown>
    methods: Record<string, Function>
  }
  const data: Record<string, unknown> = JSON.parse(JSON.stringify(def.data ?? {}))
  for (const [k, p] of Object.entries(def.properties ?? {})) data[k] = p.value
  Object.assign(data, props)
  const inst: Record<string, unknown> = { data }
  inst.setData = (patch: Record<string, unknown>) => Object.assign(data, patch)
  inst.triggerEvent = (name: string, detail: unknown) => events.push({ name, detail })
  for (const [name, fn] of Object.entries(def.methods ?? {})) {
    inst[name] = (fn as Function).bind(inst)
  }
  return inst
}

beforeEach(() => {
  events.length = 0
  cfg = null
  vi.useFakeTimers()
  vi.stubGlobal('Component', (c: Record<string, unknown>) => {
    cfg = c
  })
  mocks.fetchParticipationAudio.mockReset()
  mocks.fetchSubmissionAudio.mockReset()
  mocks.playVoice.mockReset()
  mocks.setVoiceEndedHandler.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('user-voice · 整块可点与加载态', () => {
  it('⭐ 图标和时长同在一个 catchtap 区域里：点整块（含时长）都触发 onTap', () => {
    const root = WXML.slice(WXML.indexOf('<view'), WXML.lastIndexOf('</view>') + '</view>'.length)
    expect(root).toContain('catchtap="onTap"')
    expect(root).toContain('local:user-voice')
    expect(root).toContain('{{durationText}}')
    /** 时长必须在可点区域的结束标签之前，不能落在外面 */
    expect(root.indexOf('{{durationText}}')).toBeLessThan(root.lastIndexOf('</view>'))
  })

  it('加载态用 spinner 替换波形图标，时长保留；playing 才显示强调色闪烁波形', () => {
    expect(WXML).toContain(`wx:if="{{state === 'loading'}}"`)
    expect(WXML).toContain('name="mdi:loading"')
    expect(WXML).toContain('spinner-image')
    expect(WXML).toContain('<ui-icon wx:else')
    expect(WXML).toContain('local:user-voice')
    expect(WXML).toContain("state === 'playing' ? 'text-accent animate-uv-blink' : ''")
    expect(WXML).toContain('{{durationText}}')
  })

  it('远程取址与解码期间保持 loading；出声后才切 playing；加载中重复点击忽略', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', durationMs: 2300 })
    const fetch = deferred<{ audio?: { src?: string } }>()
    const play = deferred<void>()
    mocks.fetchParticipationAudio.mockReturnValue(fetch.promise)
    mocks.playVoice.mockReturnValue(play.promise)

    const first = (inst.onTap as () => Promise<void>)()
    expect(inst.data).toMatchObject({ state: 'loading' })
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledWith('p1')

    /** 取音途中再点 = 忽略（不重复请求、不进入播放） */
    await (inst.onTap as () => Promise<void>)()
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledTimes(1)
    expect(inst.data).toMatchObject({ state: 'loading' })

    fetch.resolve({ audio: { src: 'https://remote.example/voice.mp3' } })
    await Promise.resolve()
    await Promise.resolve()
    expect(mocks.playVoice).toHaveBeenCalledWith('https://remote.example/voice.mp3', 0)
    /** 地址到了还要下载 / 解码，出声前仍是 spinner */
    expect(inst.data).toMatchObject({ state: 'loading' })

    play.resolve()
    await first
    expect(inst.data).toMatchObject({ state: 'playing' })
    expect(events).toContainEqual({ name: 'playing', detail: { playing: true } })

    ;(inst.stop as () => void)()
    expect(inst.data).toMatchObject({ state: 'unplay' })
  })

  it('加载失败回到 unplay 并允许重试，不会停在一直转的 spinner', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', durationMs: 2300 })
    mocks.fetchParticipationAudio.mockRejectedValue(new Error('network'))

    await (inst.onTap as () => Promise<void>)()
    expect(inst.data).toMatchObject({ state: 'unplay' })
    expect(events.some((e) => e.name === 'error')).toBe(true)
  })

  it('带语音分享回流：preferSrc 且有分享音频地址时直接播放，不请求受榜单开关控制的音频接口', async () => {
    await import('./user-voice')
    const inst = mount({
      participationId: 'p1',
      src: 'https://share.example/adopted.mp3',
      preferSrc: true,
      durationMs: 2300,
    })
    mocks.playVoice.mockResolvedValue(undefined)

    await (inst.onTap as () => Promise<void>)()

    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.fetchSubmissionAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).toHaveBeenCalledWith('https://share.example/adopted.mp3', 0)
    expect(inst.data).toMatchObject({ state: 'playing' })
  })
})
