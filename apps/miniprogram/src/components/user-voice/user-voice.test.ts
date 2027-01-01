import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { COPY } from '../../copy/zh-CN'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const WXML = read('./user-voice.wxml')

const mocks = vi.hoisted(() => ({
  fetchParticipationAudio: vi.fn(),
  fetchSubmissionAudio: vi.fn(),
  playVoice: vi.fn(),
  setVoiceEndedHandler: vi.fn(),
  stopVoice: vi.fn(),
  pauseVoice: vi.fn(),
  resumeVoice: vi.fn(),
  pauseWebAudio: vi.fn(),
  webAudioStatus: vi.fn(() => 'idle'),
  stopAudio: vi.fn(),
  stopCues: vi.fn(),
  pauseAudio: vi.fn(),
  resumeAudio: vi.fn(),
  showToast: vi.fn(),
  ensureCanListen: vi.fn(),
  isListenAuthed: vi.fn(),
}))

vi.mock('../../lib/api/client', () => ({
  fetchParticipationAudio: mocks.fetchParticipationAudio,
  fetchSubmissionAudio: mocks.fetchSubmissionAudio,
}))

vi.mock('../../lib/audio/webaudio', () => ({
  webAudioAvailable: () => true,
  voiceElapsedMs: () => 0,
  voicePlayerStatus: () => 'idle',
  pauseVoice: mocks.pauseVoice,
  resumeVoice: mocks.resumeVoice,
  stopVoice: mocks.stopVoice,
  pauseWebAudio: mocks.pauseWebAudio,
  webAudioStatus: mocks.webAudioStatus,
  setVoiceEndedHandler: mocks.setVoiceEndedHandler,
  playVoice: mocks.playVoice,
}))

vi.mock('../../lib/audio/play', () => ({
  playAudioUrl: vi.fn(),
  pauseAudio: mocks.pauseAudio,
  resumeAudio: mocks.resumeAudio,
  stopAudio: mocks.stopAudio,
  stopCues: mocks.stopCues,
  playbackTime: () => 0,
}))

vi.mock('../../lib/listen-auth', () => ({
  ensureCanListen: mocks.ensureCanListen,
  isListenAuthed: mocks.isListenAuthed,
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
    lifetimes?: Record<string, Function>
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
  for (const [name, fn] of Object.entries(def.lifetimes ?? {})) {
    inst[name] = (fn as Function).bind(inst)
  }
  return inst
}

/** 刷完当前微任务：取址 / 起播 / 代次检查都在微任务里收尾 */
async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

beforeEach(() => {
  events.length = 0
  cfg = null
  vi.useFakeTimers()
  vi.stubGlobal('Component', (c: Record<string, unknown>) => {
    cfg = c
  })
  vi.stubGlobal('wx', { showToast: mocks.showToast })
  mocks.fetchParticipationAudio.mockReset()
  mocks.fetchSubmissionAudio.mockReset()
  mocks.playVoice.mockReset()
  mocks.setVoiceEndedHandler.mockReset()
  mocks.stopVoice.mockReset()
  mocks.stopAudio.mockReset()
  mocks.showToast.mockReset()
  mocks.ensureCanListen.mockReset()
  mocks.ensureCanListen.mockResolvedValue(true)
  mocks.isListenAuthed.mockReset()
  mocks.isListenAuthed.mockReturnValue(true)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('user-voice · 整块可点、锁图标与加载态', () => {
  it('⭐ 图标和时长包在同一个 catchtap 容器里，外围留白也属于点击区', () => {
    const root = WXML.slice(WXML.indexOf('<view'), WXML.lastIndexOf('</view>') + '</view>'.length)
    expect(root).toContain('catchtap="onTap"')
    expect(root).toContain('local:user-voice')
    expect(root).toContain('{{durationText}}')
    expect(root).toContain('px-2 py-2')
    expect(root).toContain('-mx-2 -my-2')
    /** 时长必须在可点区域的结束标签之前，不能落在外面 */
    expect(root.indexOf('{{durationText}}')).toBeLessThan(root.lastIndexOf('</view>'))
  })

  it('加载态 spinner；主人关闭收听显示锁；未参与仍显示波形（不把未参与误画成锁）', () => {
    expect(WXML).toContain(`wx:if="{{state === 'loading'}}"`)
    expect(WXML).toContain('name="mdi:loading"')
    expect(WXML).toContain('spinner-image')
    expect(WXML).toContain(`wx:elif="{{recordingHidden}}"`)
    expect(WXML).toContain('name="mdi:lock"')
    expect(WXML).toContain('<ui-icon wx:else')
    expect(WXML).toContain('local:user-voice')
    expect(WXML).toContain("state === 'playing' ? 'text-accent animate-uv-blink' : ''")
    expect(WXML).toContain('{{durationText}}')
    /** 未参与（canListen=false）不是锁，锁只跟 recordingHidden 走 */
    expect(WXML).not.toContain('canListen')
  })

  it('⭐ 第一次点击同步进入 loading；加载中重复点击忽略；真正出声后才切 playing', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', durationMs: 2300 })
    const fetch = deferred<{ audio?: { src?: string } }>()
    const play = deferred<void>()
    mocks.fetchParticipationAudio.mockReturnValue(fetch.promise)
    mocks.playVoice.mockReturnValue(play.promise)

    const first = (inst.onTap as () => Promise<void>)()
    /** 同步断言：点在 event handler 里就应看到 loading（不等 fetch） */
    expect(inst.data).toMatchObject({ state: 'loading' })
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledWith('p1')

    /** 取音途中再点 = 忽略（不重复请求、不进入播放） */
    await (inst.onTap as () => Promise<void>)()
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledTimes(1)
    expect(inst.data).toMatchObject({ state: 'loading' })

    fetch.resolve({ audio: { src: 'https://remote.example/voice.mp3' } })
    await flush()
    expect(mocks.playVoice).toHaveBeenCalledWith('https://remote.example/voice.mp3', 0)
    /** 地址到了还要下载 / 解码，出声前仍是 spinner */
    expect(inst.data).toMatchObject({ state: 'loading' })

    play.resolve()
    await first
    await flush()
    expect(inst.data).toMatchObject({ state: 'playing' })
    expect(events).toContainEqual({ name: 'playing', detail: { playing: true } })

    ;(inst.stop as () => void)()
    expect(inst.data).toMatchObject({ state: 'idle' })
  })

  it('有直接音源（本机 / 分享回流）就不再请求服务端：确认页本机录音零网络等待', async () => {
    await import('./user-voice')
    const inst = mount({
      src: '/tmp/local-recording.mp3',
      submissionId: 's1',
      participationId: 'p1',
      durationMs: 2300,
    })
    mocks.playVoice.mockResolvedValue(undefined)

    await (inst.onTap as () => Promise<void>)()
    await flush()

    expect(mocks.fetchSubmissionAudio).not.toHaveBeenCalled()
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).toHaveBeenCalledWith('/tmp/local-recording.mp3', 0)
    expect(inst.data).toMatchObject({ state: 'playing' })
  })

  it('带语音分享回流：有 src 直接播放，不请求受榜单开关控制的接口', async () => {
    await import('./user-voice')
    const inst = mount({
      participationId: 'p1',
      src: 'https://share.example/adopted.mp3',
      durationMs: 2300,
    })
    mocks.playVoice.mockResolvedValue(undefined)

    await (inst.onTap as () => Promise<void>)()
    await flush()

    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.fetchSubmissionAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).toHaveBeenCalledWith('https://share.example/adopted.mp3', 0)
    expect(inst.data).toMatchObject({ state: 'playing' })
  })

  it('没有 src 时按 submissionId → participationId 取址；直接地址失效再用 id 兜底', async () => {
    await import('./user-voice')
    mocks.fetchSubmissionAudio.mockRejectedValue(new Error('gone'))
    mocks.fetchParticipationAudio.mockResolvedValue({ audio: { src: 'https://remote.example/fallback.mp3' } })
    mocks.playVoice.mockResolvedValue(undefined)

    const inst = mount({ src: '/tmp/gone.mp3', submissionId: 's1', participationId: 'p1' })
    mocks.playVoice.mockRejectedValueOnce(new Error('readFile fail'))

    await (inst.onTap as () => Promise<void>)()
    await flush()

    expect(mocks.fetchSubmissionAudio).toHaveBeenCalledWith('s1')
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledWith('p1')
    expect(mocks.playVoice).toHaveBeenLastCalledWith('https://remote.example/fallback.mp3', 0)
    expect(inst.data).toMatchObject({ state: 'playing' })
  })

  it('加载失败回到 idle 并允许重试，不会停在一直转的 spinner', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', durationMs: 2300 })
    mocks.fetchParticipationAudio.mockRejectedValue(new Error('network'))

    await (inst.onTap as () => Promise<void>)()
    await flush()
    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(events.some((e) => e.name === 'error')).toBe(true)
  })
})

describe('user-voice · 收听限制统一 toast（不取音、不播放）', () => {
  it('主人关闭收听：toast「用户未开放这条语音」，不请求音频', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', recordingHidden: true })
    await (inst.onTap as () => Promise<void>)()

    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).not.toHaveBeenCalled()
    expect(mocks.showToast).toHaveBeenCalledWith({
      title: COPY.messages.common.recordingHidden,
      icon: 'none',
    })
    expect(events).toContainEqual({
      name: 'unavailable',
      detail: { reason: 'hidden', message: COPY.messages.common.recordingHidden },
    })
  })

  it('单句排行榜未参与：toast「需要参与后才能收听」，不请求音频且不变锁', async () => {
    await import('./user-voice')
    const inst = mount({ participationId: 'p1', canListen: false })
    await (inst.onTap as () => Promise<void>)()

    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).not.toHaveBeenCalled()
    expect(COPY.messages.common.participantsOnlyAudio).toBe('需要参与后才能收听')
    expect(mocks.showToast).toHaveBeenCalledWith({
      title: COPY.messages.common.participantsOnlyAudio,
      icon: 'none',
    })
    expect(events).toContainEqual({
      name: 'unavailable',
      detail: { reason: 'need-participant', message: COPY.messages.common.participantsOnlyAudio },
    })
  })
})

describe('user-voice · 自动播放与共享通道', () => {
  it('autoplay=true 且允许收听：ready 即 loading → 加载完成自动播放；autoplay=false 立即停', async () => {
    await import('./user-voice')
    const fetch = deferred<{ audio?: { src?: string } }>()
    const play = deferred<void>()
    mocks.fetchParticipationAudio.mockReturnValue(fetch.promise)
    mocks.playVoice.mockReturnValue(play.promise)

    const inst = mount({ participationId: 'p1', autoplay: true })
    ;(inst.attached as () => void)()
    ;(inst.ready as () => void)()
    expect(inst.data).toMatchObject({ state: 'loading' })

    fetch.resolve({ audio: { src: 'https://remote.example/a.mp3' } })
    await flush()
    expect(inst.data).toMatchObject({ state: 'loading' })
    play.resolve()
    await flush()
    expect(inst.data).toMatchObject({ state: 'playing' })

    ;(inst.data as Record<string, unknown>).autoplay = false
    ;(inst.syncAutoPlay as () => void)()
    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.stopVoice).toHaveBeenCalled()
  })

  it('未参与 / 主人关闭时即使 autoplay=true 也不自动加载、不请求', async () => {
    await import('./user-voice')
    const denied = mount({ participationId: 'p1', autoplay: true, canListen: false })
    ;(denied.attached as () => void)()
    ;(denied.ready as () => void)()
    expect(denied.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()

    const hidden = mount({ participationId: 'p2', autoplay: true, recordingHidden: true })
    ;(hidden.attached as () => void)()
    ;(hidden.ready as () => void)()
    expect(hidden.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
  })

  it('⭐ 共享通道按代次：新卡接管后，旧卡晚到的取址结果不能出声；旧卡 stop 也不能停新卡', async () => {
    await import('./user-voice')
    const oldFetch = deferred<{ audio?: { src?: string } }>()
    const newFetch = deferred<{ audio?: { src?: string } }>()
    mocks.fetchParticipationAudio.mockImplementation((id: string) =>
      id === 'old' ? oldFetch.promise : newFetch.promise,
    )
    mocks.playVoice.mockResolvedValue(undefined)

    const oldCard = mount({ participationId: 'old', autoplay: true })
    const newCard = mount({ participationId: 'new', autoplay: true })
    ;(oldCard.data as Record<string, unknown>).instanceId = 1
    ;(newCard.data as Record<string, unknown>).instanceId = 2
    await (oldCard.onTap as () => Promise<void>)()
    await (newCard.onTap as () => Promise<void>)()
    expect(oldCard.data).toMatchObject({ state: 'loading' })
    expect(newCard.data).toMatchObject({ state: 'loading' })

    newFetch.resolve({ audio: { src: 'https://remote.example/new.mp3' } })
    await flush()
    expect(newCard.data).toMatchObject({ state: 'playing' })

    oldFetch.resolve({ audio: { src: 'https://remote.example/old.mp3' } })
    await flush()
    expect(oldCard.data).toMatchObject({ state: 'idle' })
    expect(mocks.playVoice).toHaveBeenCalledWith('https://remote.example/new.mp3', 0)
    expect(mocks.playVoice).not.toHaveBeenCalledWith('https://remote.example/old.mp3', 0)

    mocks.stopVoice.mockClear()
    ;(oldCard.stop as () => void)()
    expect(mocks.stopVoice).not.toHaveBeenCalled()
    expect(newCard.data).toMatchObject({ state: 'playing' })

    ;(newCard.stop as () => void)()
    expect(mocks.stopVoice).toHaveBeenCalled()
    expect(newCard.data).toMatchObject({ state: 'idle' })
  })
})

describe('user-voice · 未加入用户不能收听', () => {
  it('⭐ 未加入点击公开录音：先弹加入门禁，不进入 loading、不取音', async () => {
    await import('./user-voice')
    mocks.isListenAuthed.mockReturnValue(false)
    const gate = deferred<boolean>()
    mocks.ensureCanListen.mockReturnValue(gate.promise)
    const inst = mount({ participationId: 'p1', requireAuth: true })

    const tap = (inst.onTap as () => Promise<void>)()
    expect(mocks.ensureCanListen).toHaveBeenCalledTimes(1)
    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.playVoice).not.toHaveBeenCalled()

    gate.resolve(false)
    await tap
    await flush()
    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
  })

  it('门禁通过（确认加入后已加入）继续 loading → 播放', async () => {
    await import('./user-voice')
    mocks.isListenAuthed.mockReturnValue(false)
    mocks.ensureCanListen.mockResolvedValue(true)
    const fetch = deferred<{ audio?: { src?: string } }>()
    const play = deferred<void>()
    mocks.fetchParticipationAudio.mockReturnValue(fetch.promise)
    mocks.playVoice.mockReturnValue(play.promise)
    const inst = mount({ participationId: 'p1', requireAuth: true })

    const tap = (inst.onTap as () => Promise<void>)()
    await flush()
    expect(inst.data).toMatchObject({ state: 'loading' })
    expect(mocks.fetchParticipationAudio).toHaveBeenCalledWith('p1')

    fetch.resolve({ audio: { src: 'https://remote.example/gated.mp3' } })
    await flush()
    play.resolve()
    await tap
    await flush()
    expect(inst.data).toMatchObject({ state: 'playing' })
  })

  it('未加入自动播放静默跳过：不请求、不弹加入面板', async () => {
    await import('./user-voice')
    mocks.isListenAuthed.mockReturnValue(false)
    const inst = mount({ participationId: 'p1', autoplay: true, requireAuth: true })
    ;(inst.attached as () => void)()
    ;(inst.ready as () => void)()
    expect(inst.data).toMatchObject({ state: 'idle' })
    expect(mocks.fetchParticipationAudio).not.toHaveBeenCalled()
    expect(mocks.ensureCanListen).not.toHaveBeenCalled()
  })

  it('本人本机录音（requireAuth=false）不受门禁影响', async () => {
    await import('./user-voice')
    mocks.isListenAuthed.mockReturnValue(false)
    mocks.playVoice.mockResolvedValue(undefined)
    const inst = mount({ src: '/tmp/own.mp3' })
    await (inst.onTap as () => Promise<void>)()
    await flush()
    expect(mocks.ensureCanListen).not.toHaveBeenCalled()
    expect(inst.data).toMatchObject({ state: 'playing' })
  })
})
