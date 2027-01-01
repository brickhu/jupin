import { decodeFrameToSamples } from './frame-decode'
import { playBeep, playDing, stopAudio, stopCues } from './play'
import { createSpeechSession, type SpeechSession } from './speech-session'
import { stopUserVoiceChannel } from './user-voice-channel'
import {
  VAD_STATE_ZERO,
  advancePeakRms,
  advanceVad,
  autoStopAfter,
  classifyChunk,
  rmsOf,
  silenceThresholdOf,
} from './vad'
import type { VadState } from './vad'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐⭐ **录音管线（headless）** —— 麦克风 / 帧解码 / VAD / 静音自停 / 定稿，一个都没有 UI。
 *
 * 它原来是 `components/recorder` 组件；面板 UI 已经归 `<player>`（picture-in-picture 的四态），
 * 组件只剩采集这一件事 ⇒ 收成一个通用方法，页面/组件直接调，不再需要 `<recorder>` 标签。
 *
 * ## 这些是踩出来的，一条都不许退回去
 *
 * 1. **开始录音前必须把正在响的声音全停掉**（标准音 / 逐词 / 试听 + 提示音两套播放器）。
 *    麦克风就在旁边，正在响的声音会被原样录进去（转写全对、用户却没出声）。
 *    顺序：先 `stopAllAudio()` → 再 `playBeep()` → 最后开麦。
 * 2. **帧只走 `decodeFrameToSamples` 这一条路**：`RECORD_SPEC.format` 就是 mp3，
 *    按 16bit PCM 硬读会让 VAD 拿到垃圾 ⇒ 读完不停。
 * 3. **静音阈值跟着"见过的最大 RMS"走**，不能写死；低增益真机上固定阈值会永不增长。
 * 4. **`stopSent` 防重入**：满足自动结束条件后每一帧都会再判一次，不拦会连发 stop。
 * 5. **30 秒硬上限兜底**：解不出帧时 VAD 会当他还在说话，环境噪音大就永远不会自动结束。
 * 6. **"叮"只在录音落地回调里响**：说"停"那一刻麦克风还在收，提前响会被录进尾巴。
 */
const MAX_RECORD_MS = 30_000
const FRAME_MS_FALLBACK = 170
const STOP_WATCHDOG_MS = 3_000
/** 把说话强度透给宿主的节流（约 80ms 一次） */
const LEVEL_EVERY_MS = 80

export interface MicRecordResult {
  audioPath: string
  durationMs: number
  /** 本地粗筛用的波形质量 */
  voicedMs: number
  peakRms: number
}

export interface MicRecorderOptions {
  /** 这句有几个词 —— 静音自停的第二个条件（0 一律不自停） */
  wordCount: number
  /** 标准音时长（毫秒）—— 静音自停的第一个条件 */
  stdDurationMs: number
  /** 开始前响一声"嘟"（默认 true；只跟用户点击走） */
  beep?: boolean
  onStarted?: () => void
  onLevel?: (v: number) => void
  onDone?: (r: MicRecordResult) => void
  onFail?: (message: string) => void
}

export interface MicRecorder {
  start(): void
  /** 用户点「结束」/ 静音自停 / 30 秒上限都走这里；只停一次 */
  stop(): void
  /** 关面板 / 离开这一屏：**不**触发 onDone，只丢弃会话 */
  dispose(): void
  /** 是否还有活着的录音会话 */
  recording(): boolean
}

export function createMicRecorder(opts: MicRecorderOptions): MicRecorder {
  let session: SpeechSession | null = null
  let stopSent = false
  let disposed = false
  let lastFrameAt = 0
  let lastLevelAt = 0
  let peakRms = 0
  let vad: VadState = { ...VAD_STATE_ZERO }
  let recordTimeout: ReturnType<typeof setTimeout> | null = null
  let stopWatchdog: ReturnType<typeof setTimeout> | null = null

  const clearTimers = (): void => {
    if (recordTimeout !== null) {
      clearTimeout(recordTimeout)
      recordTimeout = null
    }
    if (stopWatchdog !== null) {
      clearTimeout(stopWatchdog)
      stopWatchdog = null
    }
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    clearTimers()
    session?.dispose()
    session = null
    stopSent = false
  }

  const fail = (message: string): void => {
    if (disposed) return
    dispose()
    opts.onFail?.(message)
  }

  const requestStop = (): void => {
    if (stopSent || disposed) return
    stopSent = true
    if (recordTimeout !== null) {
      clearTimeout(recordTimeout)
      recordTimeout = null
    }
    session?.stop()
    /** 看门狗：3 秒还没等到回调就当这一轮失败（清除点：onDone / fail / dispose） */
    stopWatchdog = setTimeout(() => {
      stopWatchdog = null
      fail(COPY.messages.lib.audioMicRecorder.requestStop)
    }, STOP_WATCHDOG_MS)
  }

  const onDone = (r: { audioPath: string; durationMs: number }): void => {
    if (disposed) return
    /** ⚠️ 必须在这里响：说"停"时麦克风还在收，提前响会被录进用户录音的尾巴 */
    playDing()
    clearTimers()
    session = null
    opts.onDone?.({
      audioPath: r.audioPath,
      durationMs: r.durationMs,
      voicedMs: vad.voicedMs,
      peakRms,
    })
  }

  const onFrame = async (frame: ArrayBuffer): Promise<void> => {
    const samples = await decodeFrameToSamples(frame)
    if (disposed || !session) return

    /** ⚠️ 帧间隔用手表量，不用写死的 170ms：设备忙时帧会变稀 */
    const now = Date.now()
    const frameMs = lastFrameAt > 0 ? Math.min(1000, now - lastFrameAt) : FRAME_MS_FALLBACK
    lastFrameAt = now

    /** ⭐ 先更新"见过的最大 RMS"，再用它算阈值 */
    const rms = rmsOf(samples)
    peakRms = advancePeakRms(peakRms, rms)
    if (now - lastLevelAt >= LEVEL_EVERY_MS) {
      lastLevelAt = now
      opts.onLevel?.(Math.max(0, Math.min(1, rms * 8)))
    }

    /** ⚠️ `classifyChunk` 拿不到采样时走 'undecodable'（当成他还在说话）—— 安全方向 */
    const kind = classifyChunk(samples, silenceThresholdOf(peakRms))
    vad = advanceVad(vad, kind, frameMs)

    /** ⚠️ `autoStopAfter` 的第一条是 `wordCount <= 0 ⇒ false`；宿主必须从正文兜底词数 */
    if (opts.wordCount <= 0) return
    if (autoStopAfter({ ...vad, wordCount: opts.wordCount, stdDurationMs: opts.stdDurationMs })) {
      if (stopSent) return
      requestStop()
    }
  }

  const start = (): void => {
    disposed = false
    stopSent = false
    /** ⚠️ 顺序：全停 → "嘟" → 开麦；并行的只有"嘟"的播放（不阻塞开麦） */
    stopAudio()
    stopCues()
    stopUserVoiceChannel()
    if (opts.beep !== false) {
      void playBeep().catch(() => {
        /* 提示音失败不影响录音 */
      })
    }
    if (disposed) return

    lastFrameAt = 0
    lastLevelAt = 0
    peakRms = 0
    vad = { ...VAD_STATE_ZERO }
    session = createSpeechSession({
      onFrame: (f) => void onFrame(f),
      onDone: (r) => onDone(r),
      onError: (e) => fail(e.message || COPY.messages.common.recordingFailed),
    })
    session.start()
    opts.onStarted?.()
    recordTimeout = setTimeout(requestStop, MAX_RECORD_MS)
  }

  return {
    start,
    stop: requestStop,
    dispose,
    recording: () => session !== null && !disposed,
  }
}
