/**
 * ⭐⭐ **Web Audio 播放内核**（用户 2026-12-07 指定方向）。
 *
 * 为什么换掉 `InnerAudioContext`：
 *   · `InnerAudioContext` 的位置/事件在真机上不可靠（`onCanplay` 只触发一次、
 *     `seek` 偶发 `operateAudio:fail`、`onTimeUpdate` 可能只来一次），
 *     导致"逐词跟随"必须靠猜；
 *   · Web Audio 给的是一个**音频硬件时钟** `ctx.currentTime`，
 *     声音与位置来自同一个时钟 ⇒ 逐词与三原色**天生同步**，不需要任何回调对齐。
 *
 * 结构：
 *   `decode(src)` 把 mp3 解成 `AudioBuffer` 并**缓存**（同一句只解码一次）；
 *   `play(buffer, fromMs)` 每次播放都**新建 BufferSource**（位置天然从 fromMs 开始，不需要 seek）；
 *   `elapsedMs()` = `(ctx.currentTime - startedAtCtx) * 1000 + fromMs`。
 *
 * ⚠️ 本文件**不做业务判断**（不管哪一句、不管高亮）：只提供"播/停/位置"。
 * ⚠️ 提示音（嘟/叮）仍走 `InnerAudioContext`，不在这里。
 */

/** 只声明我们用到的部分（小程序 typings 里 WebAudio 类型不完整） */
import { BASE_URL } from '../../config'
import { resolveCloudFileUrl } from '../cloud-file'

interface WebAudioBuffer {
  duration: number
}
interface WebAudioSource {
  buffer: WebAudioBuffer | null
  onended: (() => void) | null
  connect: (node: unknown) => void
  start: (when?: number, offset?: number) => void
  stop: () => void
  /** ⭐ 背景乐用：无限循环（微信的 BufferSourceNode 支持，见官方文档） */
  loop?: boolean
}
interface WebAudioGain {
  gain: { value: number }
  connect: (node: unknown) => void
}
interface WebAudioCtx {
  currentTime: number
  destination: unknown
  /** 'suspended' | 'running' | 'closed'（基础库 2.19+ 有；旧版读不到就当 running） */
  state?: string
  /** 把被挂起的上下文恢复为 running（真机被系统/别的音频打断后必须调） */
  resume?: () => Promise<void>
  decodeAudioData: (
    data: ArrayBuffer,
    ok: (buf: WebAudioBuffer) => void,
    fail: (err: unknown) => void,
  ) => void
  createBufferSource: () => WebAudioSource
  createGain: () => WebAudioGain
  close?: () => void
}

type AudioCtxFactory = () => WebAudioCtx

let ctxFactory: AudioCtxFactory = () => (wx as unknown as { createWebAudioContext: () => WebAudioCtx }).createWebAudioContext()

/** ⭐ 仅供测试注入假上下文 */
export function __setAudioCtxFactory(f: AudioCtxFactory | null): void {
  ctxFactory = f ?? (() => (wx as unknown as { createWebAudioContext: () => WebAudioCtx }).createWebAudioContext())
}

/**
 * ⭐ **当前环境是否支持 Web Audio**（基础库 2.19+；文档要求低版本做兼容处理）。
 * 不支持时调用方必须回退到 `InnerAudioContext`。
 */
export function webAudioAvailable(): boolean {
  try {
    return typeof (wx as unknown as { createWebAudioContext?: unknown }).createWebAudioContext === 'function'
  } catch {
    return false
  }
}

let ctx: WebAudioCtx | null = null
function audioCtx(): WebAudioCtx {
  if (!ctx) ctx = ctxFactory()
  return ctx
}

/**
 * ⭐ 确保 WebAudioContext 处于 running 再起播。
 *
 * ⚠️⚠️ 真机上 WebAudioContext 可能被挂起（state='suspended'）：
 *    · 系统音频打断（来电 / 闹钟 / 别的 App 抢音频）；
 *    · 之前用 InnerAudioContext 播提示音时，音频会话切换也可能把它挂起。
 *    挂起后 `currentTime` 不再前进、source 出来也没声 —— 而我们的状态机以为还在播
 *    ⇒ 逐词/光冻住、之后点播放也一直没声。
 *    ⚠️ 之前整个项目从没调用过 `resume()` / 没读过 `state`。
 *    ⇒ 每次起播前检查一次；读不到 state / 没有 resume 的旧基础库直接跳过。
 */
async function ensureRunning(ac: WebAudioCtx): Promise<void> {
  try {
    if (ac.state === 'suspended' && typeof ac.resume === 'function') await ac.resume()
  } catch {
    /* 恢复失败不阻断起播尝试；下一次播放前会再试 */
  }
}

/** ⭐ 解码缓存：src ⇒ AudioBuffer（同一句只解码一次） */
const bufferCache = new Map<string, Promise<WebAudioBuffer>>()
/** 缓存上限：会话内最多缓存 8 句，够覆盖"当前 + 前后各几句" */
const CACHE_MAX = 8

function readArrayBuffer(src: string): Promise<ArrayBuffer> {
  /**
   * ⚠️⚠️ **云存储 fileID 必须先换址**（用户 2026-12-07：PB 态放不出用户录音）。
   *    `cloud://` 不是 http(s)，`wx.request` 直接拿会被拒；原来的 InnerAudioContext 路径
   *    有 `resolveCloudFileUrl` 做这一步，Web Audio 这条新路一开始漏了 ——
   *    于是"用户的录音（存在对象存储里）"在 PB 态播不出来。
   */
  /**
   * ⚠️⚠️ **相对路径要补 API 基地址**（用户 2026-12-07：PB 态用户录音放不出来，模拟器也复现）。
   *    本机模式服务端返回的是 `/media/submission/:id` 这种相对路径；
   *    直接交给 `FileSystemManager.readFile` 会被当成**本地文件**读，报
   *    `readFile:fail no such file`（老的 `playAudioUrl` 有这一步，Web Audio 这条新路漏了）。
   */
  if (src.startsWith('/')) {
    const base = String(BASE_URL || '').replace(/\/+$/, '')
    if (base) src = base + src
  }
  if (/^cloud:\/\//.test(src)) {
    /**
     * ⚠️⚠️ **云 fileID 用 `wx.cloud.downloadFile` 拿本地临时文件，不要走"换址 + wx.request"**
     *    （用户 2026-12-09：dev 真机 PB 点播放 →「这段语音播不出来」）。
     *    换址拿到的是 `https://<env>.tcb.qcloud.la/...` 的**临时下载地址**，
     *    而 `wx.request` 到它需要配「request 合法域名」—— 真机上没配就被拒，
     *    模拟器（不校验域名）却完全正常。
     *    `downloadFile` 走的是云开发通道，**不需要任何域名白名单**。
     */
    return downloadCloudFile(src).then((filePath) => readArrayBuffer(filePath))
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    /** 1) 远端地址 */
    if (/^https?:/i.test(src)) {
      wx.request({
        url: src,
        responseType: 'arraybuffer',
        success: (res) => {
          const data = res.data as ArrayBuffer
          if (data && typeof (data as { byteLength?: number }).byteLength === 'number') resolve(data)
          else reject(new Error('音频数据为空'))
        },
        fail: (res) => reject(new Error((res && res.errMsg) || '音频下载失败')),
      })
      return
    }
    /** 2) 本地文件（下载/缓存后的临时路径） */
    try {
      const fs = wx.getFileSystemManager()
      fs.readFile({
        filePath: src,
        success: (res) => resolve(res.data as ArrayBuffer),
        fail: (res) => reject(new Error((res && res.errMsg) || '音频读取失败')),
      })
    } catch (err) {
      reject(err instanceof Error ? err : new Error('音频读取失败'))
    }
  })
}

/**
 * ⭐ 云存储 fileID → 本地临时文件路径（`wx.cloud.downloadFile`）。
 * ⚠️ 没有云能力（老基础库 / 未初始化）时退回"换址 + request"，至少模拟器能用。
 */
function downloadCloudFile(fileID: string): Promise<string> {
  const cloud = (wx as unknown as { cloud?: { downloadFile?: (o: unknown) => void } }).cloud
  if (typeof cloud?.downloadFile !== 'function') {
    return resolveCloudFileUrl(fileID).then((url) => {
      if (!url) throw new Error('音频地址获取失败')
      return url
    })
  }
  return new Promise<string>((resolve, reject) => {
    cloud.downloadFile!({
      fileID,
      success: (res: { tempFilePath?: string }) => {
        const p = res?.tempFilePath ?? ''
        if (p) resolve(p)
        else reject(new Error('音频下载为空'))
      },
      fail: (err: { errMsg?: string }) => reject(new Error(err?.errMsg || '音频下载失败')),
    })
  })
}

/** 解码一条音频（带缓存）。失败会把缓存项删掉，允许下次重试。 */
export function decodeAudio(src: string): Promise<WebAudioBuffer> {
  const hit = bufferCache.get(src)
  if (hit) return hit
  const job = readArrayBuffer(src)
    .then(
      (data) =>
        new Promise<WebAudioBuffer>((resolve, reject) => {
          audioCtx().decodeAudioData(data, resolve, (err) => reject(new Error('音频解码失败：' + String(err))))
        }),
    )
    .catch((err) => {
      bufferCache.delete(src)
      throw err
    })
  bufferCache.set(src, job)
  /** 超上限时丢掉最早的一条（Map 保持插入顺序） */
  if (bufferCache.size > CACHE_MAX) {
    const oldest = bufferCache.keys().next().value
    if (typeof oldest === 'string') bufferCache.delete(oldest)
  }
  return job
}

/* ── 播放状态 ─────────────────────────────────────────────── */

type WebAudioStatus = 'idle' | 'playing' | 'paused'

let status: WebAudioStatus = 'idle'
/** 本次播放从哪个 offset 开始（毫秒） */
let offsetMs = 0
/** 开始播时 `ctx.currentTime` 的快照（秒） */
let startedAtCtx = 0
let source: WebAudioSource | null = null
let gain: WebAudioGain | null = null
/** 播完/被停时的回调（业务层用来推进到下一句） */
let endedHandler: (() => void) | null = null
let currentSrc = ''

export function setWebAudioEndedHandler(cb: (() => void) | null): void {
  endedHandler = cb
}

export function webAudioStatus(): WebAudioStatus {
  return status
}

export function webAudioSrc(): string {
  return currentSrc
}

/**
 * ⭐ 当前播放位置（毫秒）。
 * 播放中由音频时钟算；暂停时冻结在暂停那一刻；idle 为 0。
 * ⚠️ 这是本模块唯一的"位置真相"。
 */
export function elapsedMs(): number {
  if (status === 'playing') {
    const passed = (audioCtx().currentTime - startedAtCtx) * 1000
    return Math.max(0, offsetMs + passed)
  }
  return status === 'paused' ? offsetMs : 0
}

function stopSource(): void {
  if (!source) return
  try {
    source.onended = null
    source.stop()
  } catch {
    /* 已经停了 */
  }
  source = null
}

/**
 * ⭐ 从 `fromMs` 开始播这条音频。
 * ⚠️ 每次都是**新的 BufferSource** ⇒ 不存在"位置带到下一句"。
 */
export async function playWebAudio(src: string, fromMs = 0, opts: { loop?: boolean } = {}): Promise<void> {
  const buffer = await decodeAudio(src)
  const ac = audioCtx()
  /** ⚠️ 先恢复上下文再取时钟：挂起期间的 currentTime 不会走 */
  await ensureRunning(ac)
  stopSource()
  if (!gain) {
    gain = ac.createGain()
    gain.connect(ac.destination)
  }
  const s = ac.createBufferSource()
  s.buffer = buffer
  s.connect(gain)
  offsetMs = Math.max(0, Math.round(fromMs))
  startedAtCtx = ac.currentTime
  status = 'playing'
  currentSrc = src
  s.onended = () => {
    /** ⚠️ 我们自己调 stop 时已经摘掉 onended，这里一定是"自然播完" */
    if (source !== s) return
    status = 'idle'
    source = null
    endedHandler?.()
  }
  source = s
  try {
    s.start(0, offsetMs / 1000)
  } catch (err) {
    status = 'idle'
    source = null
    throw err instanceof Error ? err : new Error('播放失败')
  }
  void opts
}

/** 暂停：冻结位置，停掉 source（继续时用新 source 从冻结位置起播） */
export function pauseWebAudio(): void {
  if (status !== 'playing') return
  offsetMs = elapsedMs()
  status = 'paused'
  stopSource()
}

/** 继续：从冻结位置起播 */
export async function resumeWebAudio(): Promise<void> {
  if (status !== 'paused') return
  const from = offsetMs
  const src = currentSrc
  if (!src) return
  await playWebAudio(src, from)
}

/** 停止：位置归零。⚠️ 不触发 endedHandler（那是"自然播完"的语义） */
export function stopWebAudio(): void {
  stopSource()
  status = 'idle'
  offsetMs = 0
  startedAtCtx = 0
}

/** 设置音量（0~1） */
export function setWebAudioVolume(v: number): void {
  if (!gain) return
  gain.gain.value = Math.max(0, Math.min(1, v))
}

/* ── 背景乐通道（radio）：一条包内音频的无限循环 ─────────────────────
 *
 * ⚠️ 为什么单独一条通道：标准音 / 录音回放 / 音效各有自己的 source、gain 与时钟；
 *    背景乐与它们**可以同时响**（刷句子时一直在），但位置和生命周期互不相干。
 *    共用标准音那一路的话，换一句就会把背景乐掐掉。
 * ⚠️ 这条通道只管「循环放 / 停 / 改音量」；什么时候该响、压多低（duck）
 *    全在 `lib/audio/radio.ts`（首页电台的业务状态机）。
 */

let loopStatus: WebAudioStatus = 'idle'
let loopOffsetMs = 0
let loopStartedAt = 0
let loopSource: WebAudioSource | null = null
let loopGain: WebAudioGain | null = null
let loopVolume = 0.2
let loopDurationMs = 0
/**
 * ⚠️ 异步起播的**代次**：`playWebAudioLoop` 要等解码；等待期间被 stop
 *    或又发起一次播放 ⇒ 旧的那次回来必须直接 return（否则停了照样出声）。
 */
let loopToken = 0

export function webAudioLoopStatus(): WebAudioStatus {
  return loopStatus
}

/** 这条循环音频的总长（毫秒）。还没解过码 / 读不到就是 0。 */
export function webAudioLoopDurationMs(): number {
  return loopDurationMs
}

/** 当前播到哪（毫秒，从本次 start 的 offset 起算；播放中由音频时钟推进） */
export function webAudioLoopElapsedMs(): number {
  if (loopStatus !== 'playing') return 0
  const passed = (audioCtx().currentTime - loopStartedAt) * 1000
  return Math.max(0, loopOffsetMs + passed)
}

function stopLoopSource(): void {
  if (!loopSource) return
  try {
    loopSource.onended = null
    loopSource.stop()
  } catch {
    /* 已经停了 */
  }
  loopSource = null
}

/**
 * 循环播一条**包内**音频（和音效一样走 FileSystemManager + decodeAudioData 缓存）。
 * `fromMs` 是「从循环的哪一秒接着放」—— 暂停 / 切页回来接着上次的位置。
 */
export async function playWebAudioLoop(src: string, fromMs = 0): Promise<void> {
  const myToken = ++loopToken
  const buffer = await decodePackageAudio(src)
  if (myToken !== loopToken) return
  const ac = audioCtx()
  await ensureRunning(ac)
  if (myToken !== loopToken) return
  stopLoopSource()
  if (!loopGain) {
    loopGain = ac.createGain()
    loopGain.connect(ac.destination)
  }
  loopGain.gain.value = loopVolume

  const durationMs = Math.max(0, Number(buffer.duration) * 1000)
  const wantMs = Math.max(0, Math.round(fromMs))
  const startMs = durationMs > 0 ? wantMs % durationMs : wantMs
  const s = ac.createBufferSource()
  s.buffer = buffer
  s.loop = true
  s.connect(loopGain)
  loopDurationMs = durationMs
  loopOffsetMs = startMs
  loopStartedAt = ac.currentTime
  loopStatus = 'playing'
  loopSource = s
  s.onended = () => {
    /** 正常 loop=true 时不会走到这里；万一某基础库不认 loop，至少把状态清干净 */
    if (loopSource !== s) return
    loopStatus = 'idle'
    loopSource = null
  }
  try {
    s.start(0, loopOffsetMs / 1000)
  } catch (err) {
    loopStatus = 'idle'
    loopSource = null
    throw err instanceof Error ? err : new Error('背景乐播放失败')
  }
}

/** 停掉循环（位置归零）。radio 的业务状态机在停之前自己记下「接着放的位置」。 */
export function stopWebAudioLoop(): void {
  loopToken += 1
  stopLoopSource()
  loopStatus = 'idle'
  loopOffsetMs = 0
  loopStartedAt = 0
}

/** 设置背景乐音量（0~1；没有 gain 时先记下，起播时生效） */
export function setWebAudioLoopVolume(v: number): void {
  loopVolume = Math.max(0, Math.min(1, v))
  if (loopGain) loopGain.gain.value = loopVolume
}


/* ── 旁路通道：用户录音 / 试听（与标准音互不影响，可同时存在）────────────
 * ⚠️ 为什么不复用上面那一路：标准音与"用户自己的录音"是**两路独立声音**，
 *    它们各有自己的位置与生命周期；共用一路会出现"播录音把原声停了"或反过来。
 * ⚠️ 两路共用同一个 WebAudioContext 与解码缓存，但**各自的 source / gain / 时钟**。
 */

let voiceStatus: WebAudioStatus = 'idle'
let voiceOffsetMs = 0
let voiceStartedAt = 0
let voiceSource: WebAudioSource | null = null
let voiceGain: WebAudioGain | null = null
let voiceSrc = ''
let voiceEnded: (() => void) | null = null

export function setVoiceEndedHandler(cb: (() => void) | null): void {
  voiceEnded = cb
}

export function voicePlayerStatus(): WebAudioStatus {
  return voiceStatus
}

/** 旁路通道当前位置（毫秒）—— 录音进度条用它 */
export function voiceElapsedMs(): number {
  if (voiceStatus === 'playing') {
    return Math.max(0, voiceOffsetMs + (audioCtx().currentTime - voiceStartedAt) * 1000)
  }
  return voiceStatus === 'paused' ? voiceOffsetMs : 0
}

function stopVoiceSource(): void {
  if (!voiceSource) return
  try {
    voiceSource.onended = null
    voiceSource.stop()
  } catch {
    /* 已经停了 */
  }
  voiceSource = null
}

/** 播用户录音（旁路通道） */
export async function playVoice(src: string, fromMs = 0): Promise<void> {
  const buffer = await decodeAudio(src)
  const ac = audioCtx()
  await ensureRunning(ac)
  stopVoiceSource()
  if (!voiceGain) {
    voiceGain = ac.createGain()
    voiceGain.connect(ac.destination)
  }
  const s = ac.createBufferSource()
  s.buffer = buffer
  s.connect(voiceGain)
  voiceOffsetMs = Math.max(0, Math.round(fromMs))
  voiceStartedAt = ac.currentTime
  voiceStatus = 'playing'
  voiceSrc = src
  s.onended = () => {
    if (voiceSource !== s) return
    voiceStatus = 'idle'
    voiceSource = null
    voiceOffsetMs = 0
    voiceEnded?.()
  }
  voiceSource = s
  try {
    s.start(0, voiceOffsetMs / 1000)
  } catch (err) {
    voiceStatus = 'idle'
    voiceSource = null
    throw err instanceof Error ? err : new Error('录音播放失败')
  }
}

export function pauseVoice(): void {
  if (voiceStatus !== 'playing') return
  voiceOffsetMs = voiceElapsedMs()
  voiceStatus = 'paused'
  stopVoiceSource()
}

export async function resumeVoice(): Promise<void> {
  if (voiceStatus !== 'paused') return
  const from = voiceOffsetMs
  const src = voiceSrc
  if (!src) return
  await playVoice(src, from)
}

export function stopVoice(): void {
  stopVoiceSource()
  voiceStatus = 'idle'
  voiceOffsetMs = 0
  voiceStartedAt = 0
}

/* ── 短音效（flash scene cue / 录音与答题提示音）：同一个 WebAudioContext ──────────
 *
 * ⚠️⚠️ 为什么不走 InnerAudioContext：
 *    · 真机上 InnerAudioContext 会申请系统音频会话；在 WebAudio 正在播放/刚播完时
 *      播提示音，可能把 WebAudioContext 挂起/抢走音频焦点 ⇒ player 无声、状态机还在播；
 *    · 两套引擎（WebAudio 标准音 + InnerAudio 提示音）本来就容易互相打断。
 * ⇒ 短音效也走这一个 WebAudioContext：与标准音天然混播，不切音频会话。
 *    包内 wav 用 FileSystemManager.readFile → decodeAudioData（单独缓存，不与句子的
 *    8 条解码缓存争淘汰位）。
 * ⚠️ 不支持 WebAudio / 解码失败时由调用方（lib/audio/play）回退 InnerAudioContext。
 * ⚠️ 本组函数**不碰** status / currentSrc / source / endedHandler（那是标准音的）。
 */

interface ActiveCue {
  source: WebAudioSource
  finish: () => void
}
const activeCues = new Set<ActiveCue>()
/** 音效缓冲缓存：src ⇒ AudioBuffer；独立于 bufferCache（不会被句子挤出） */
const cueBufferCache = new Map<string, Promise<WebAudioBuffer>>()

/** 当前有没有正在响的 WebAudio 短音效 —— 背景乐据此让位（lib/audio/radio.ts） */
export function hasActiveWebAudioCues(): boolean {
  return activeCues.size > 0
}

/**
 * 读**包内** wav。⚠️ 不能走 readArrayBuffer：它会把 `/assets/...` 当服务端相对路径补 BASE_URL，
 * 而音效是代码包资源，只认 FileSystemManager 的包内路径。
 */
function readPackageAudio(src: string): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    try {
      wx.getFileSystemManager().readFile({
        filePath: src,
        success: (res) => {
          const data = res.data as ArrayBuffer
          if (data && typeof (data as { byteLength?: number }).byteLength === 'number') resolve(data)
          else reject(new Error('音效数据为空'))
        },
        fail: (res) => reject(new Error((res && res.errMsg) || '音效读取失败')),
      })
    } catch (err) {
      reject(err instanceof Error ? err : new Error('音效读取失败'))
    }
  })
}

/** 解一条包内音频（音效 / 背景乐共用；带独立缓存，失败会删除缓存项允许重试） */
function decodePackageAudio(src: string): Promise<WebAudioBuffer> {
  const hit = cueBufferCache.get(src)
  if (hit) return hit
  const job = readPackageAudio(src)
    .then(
      (data) =>
        new Promise<WebAudioBuffer>((resolve, reject) => {
          audioCtx().decodeAudioData(data, resolve, (err) => reject(new Error('音效解码失败：' + String(err))))
        }),
    )
    .catch((err) => {
      cueBufferCache.delete(src)
      throw err
    })
  cueBufferCache.set(src, job)
  return job
}

/**
 * ⭐ 预热音效缓冲（app 启动 / 首次使用时调一次）：先把包内 wav 读出来解码，第一次响不用等。
 * ⚠️ 异步、失败静默（播放时会回退 InnerAudioContext）。
 */
export function preloadWebAudioCues(srcs: readonly string[]): void {
  for (const src of srcs || []) {
    if (!src) continue
    try {
      void decodePackageAudio(src).catch(() => {
        /* 解码失败：由 playCue 回退 InnerAudioContext */
      })
    } catch {
      /* ignore */
    }
  }
}

/** 停掉所有正在响的 WebAudio 音效（各自 done 立刻 resolve） */
export function stopWebAudioCues(): void {
  for (const cue of Array.from(activeCues)) {
    try {
      cue.source.onended = null
      cue.source.stop()
    } catch {
      /* 已经停了 */
    }
    cue.finish()
  }
}

/**
 * 播一条包内短音效（**同一个 WebAudioContext**）。
 * 返回的 Promise 在播完 / 被 stopWebAudioCues 停掉时 resolve；
 * 读文件、解码、起播失败时 reject（调用方据此回退 InnerAudioContext）。
 * @param opts.volume 0~1；缺省 0.7
 */
export async function playWebAudioCue(src: string, opts: { volume?: number } = {}): Promise<void> {
  const ac = audioCtx()
  await ensureRunning(ac)
  const buffer = await decodePackageAudio(src)
  const s = ac.createBufferSource()
  s.buffer = buffer
  try {
    const g = ac.createGain()
    const v = Number(opts.volume)
    g.gain.value = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.7
    s.connect(g)
    g.connect(ac.destination)
  } catch {
    /** 个别基础库 createGain 不可用：直连 destination（音量退回素材峰值） */
    try {
      s.connect(ac.destination)
    } catch {
      /* 连接失败交给 start()/调用方兜底 */
    }
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const entry: ActiveCue = {
      source: s,
      finish: () => {
        if (settled) return
        settled = true
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        activeCues.delete(entry)
        resolve()
      },
    }
    activeCues.add(entry)
    s.onended = () => entry.finish()
    const durMs = Number(buffer.duration) > 0 ? Number(buffer.duration) * 1000 : 350
    timer = setTimeout(() => entry.finish(), Math.max(350, Math.round(durMs) + 150))
    try {
      s.start(0)
    } catch (err) {
      settled = true
      if (timer !== null) clearTimeout(timer)
      activeCues.delete(entry)
      try {
        s.onended = null
      } catch {
        /* ignore */
      }
      reject(err instanceof Error ? err : new Error('音效播放失败'))
    }
  })
}

/**
 * 只读诊断（自动化 / 排查"WebAudio 是否被挂起"用）：不改变任何状态。
 * state 取底层 WebAudioContext.state（真机被挂起时是 'suspended'）。
 */
export function webAudioDiag(): {
  hasCtx: boolean
  state: string
  status: WebAudioStatus
  elapsedMs: number
  src: string
  cueActive: number
} {
  return {
    hasCtx: !!ctx,
    state: ctx && typeof ctx.state === 'string' ? ctx.state : 'unknown',
    status,
    elapsedMs: Math.round(elapsedMs()),
    src: currentSrc,
    cueActive: activeCues.size,
  }
}

/** 仅供测试/诊断：清空解码缓存 */
export function __clearWebAudioCache(): void {
  bufferCache.clear()
  cueBufferCache.clear()
}
