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
}
interface WebAudioGain {
  gain: { value: number }
  connect: (node: unknown) => void
}
interface WebAudioCtx {
  currentTime: number
  destination: unknown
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

/** 仅供测试/诊断：清空解码缓存 */
export function __clearWebAudioCache(): void {
  bufferCache.clear()
}
