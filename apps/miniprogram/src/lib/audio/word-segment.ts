/**
 * ⭐ 逐词回放的词段修正（客户端，2026-12-23 定）。
 *
 * 讯飞 `word.beg_pos/end_pos` 是粗粒度的词边界：直接按它切片时，
 *   · 短词（the / but）只有几十毫秒，常常听不到；
 *   · 长词的起音 / 收尾会被切掉一截；
 *   · 在连续语流里边界不一定落在能量谷底。
 *
 * 这里**不重新识别**，只用已经拿到的整句 PCM/RMS 能量包络把边界向外扩到真实起落，
 * 并保底补前后余量 / 最短可听时长。只扩不缩 —— 宁可比原边界多听一点，不可切掉音头音尾。
 * 拿不到音频包络时退回纯 padding。
 */
import { decodeAudio } from './webaudio'

export interface WordSegment {
  startMs: number
  endMs: number
}

const FRAME_MS = 10
/** 边界外侧再补的余量（毫秒） */
const GUARD_MS = 90
/** 任何词至少播这么久，避免 60ms 的 the 听不到 */
export const WORD_SEGMENT_MIN_MS = 200
const ENVELOPE_CACHE_MAX = 6

/** 把 PCM 采样的振幅（-1..1）按 10ms 一帧算成 RMS 包络（纯函数） */
export function rmsEnvelope(samples: Float32Array, sampleRate: number, frameMs = FRAME_MS): number[] {
  if (!samples || samples.length === 0 || !(sampleRate > 0)) return []
  const step = Math.max(1, Math.round((sampleRate * frameMs) / 1000))
  const out: number[] = []
  for (let i = 0; i < samples.length; i += step) {
    const end = Math.min(samples.length, i + step)
    let sq = 0
    for (let j = i; j < end; j++) sq += (samples[j] ?? 0) ** 2
    out.push(Math.sqrt(sq / Math.max(1, end - i)))
  }
  return out
}

/** 只加安全余量（不读波形时也先做这一层）：短词至少 200ms，边界向外放 90ms */
export function padWordSegment(seg: WordSegment, durationMs?: number): WordSegment {
  const max = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : Infinity
  let start = Math.max(0, Math.min(max, seg.startMs - GUARD_MS))
  let end = Math.min(max, seg.endMs + GUARD_MS)
  const need = WORD_SEGMENT_MIN_MS - (end - start)
  if (need > 0) {
    start = Math.max(0, start - Math.ceil(need / 2))
    end = Math.min(max, end + Math.ceil(need / 2))
    if (end - start < WORD_SEGMENT_MIN_MS) start = Math.max(0, end - WORD_SEGMENT_MIN_MS)
    if (end - start < WORD_SEGMENT_MIN_MS) end = Math.min(max, start + WORD_SEGMENT_MIN_MS)
  }
  return { startMs: Math.round(start), endMs: Math.round(end) }
}

/**
 * 用 10ms RMS 包络修词段：
 *   1. 在 `[start-90, end+90]` 里找峰值的 10% 作为「有声音」线（噪声底也过线的，保持原边界）；
 *   2. 从原边界向外扫，把前后仍高于阈值的帧纳入；
 *   3. 只扩不缩，并保证 ≥200ms。
 * 纯函数，便于单测（给定包络即可）。
 */
export function refineWordSegmentByEnvelope(seg: WordSegment, envelope: number[], frameMs = FRAME_MS): WordSegment {
  if (!(seg.endMs > seg.startMs) || !envelope || envelope.length === 0) return { ...seg }
  const frameCount = envelope.length
  const totalMs = frameCount * frameMs
  /** 只看 ±50ms：再远就会抓到邻词，不能把波形证据变成“扩到别人家” */
  const EXTEND_FRAMES = Math.ceil(50 / frameMs)
  const i0 = Math.max(0, Math.floor(seg.startMs / frameMs) - EXTEND_FRAMES)
  const i1 = Math.min(frameCount, Math.ceil(seg.endMs / frameMs) + EXTEND_FRAMES)
  if (i1 <= i0) return padWordSegment(seg, totalMs)
  let peak = 0
  for (let i = i0; i < i1; i++) if (envelope[i]! > peak) peak = envelope[i]!
  const threshold = peak * 0.1
  if (!(peak > 1e-5)) return padWordSegment(seg, totalMs)
  let first = i0
  while (first < i1 && envelope[first]! < threshold) first++
  let last = i1 - 1
  while (last >= i0 && envelope[last]! < threshold) last--
  if (first > last) return padWordSegment(seg, totalMs)
  /** 只扩不缩：把能量边界纳入；再加 10ms 防抖余量（不是 padWordSegment 的 90ms） */
  let start = Math.max(0, Math.min(seg.startMs, first * frameMs) - (first > 0 ? 10 : 0))
  let end = Math.min(totalMs, Math.max(seg.endMs, (last + 1) * frameMs) + (last + 1 < frameCount ? 10 : 0))
  /** 短词保底 200ms：只补不足的部分，不再重复加整个 GUARD */
  const need = WORD_SEGMENT_MIN_MS - (end - start)
  if (need > 0) {
    start = Math.max(0, start - Math.ceil(need / 2))
    end = Math.min(totalMs, end + Math.ceil(need / 2))
    if (end - start < WORD_SEGMENT_MIN_MS) start = Math.max(0, end - WORD_SEGMENT_MIN_MS)
    if (end - start < WORD_SEGMENT_MIN_MS) end = Math.min(totalMs, start + WORD_SEGMENT_MIN_MS)
  }
  return { startMs: Math.round(start), endMs: Math.round(end) }
}

type DecodableAudio = {
  duration?: number
  sampleRate?: number
  getChannelData?: (channel: number) => Float32Array
}

const envelopeCache = new Map<string, Promise<number[] | null>>()

async function envelopeOf(src: string): Promise<number[] | null> {
  const hit = envelopeCache.get(src)
  if (hit) return hit
  const job = (async () => {
    try {
      /** 复用 webaudio 的解码缓存：同一句只 decode 一次 */
      const audio = (await decodeAudio(src)) as unknown as DecodableAudio
      if (typeof audio.getChannelData !== 'function' || !(Number(audio.sampleRate) > 0)) return null
      return rmsEnvelope(audio.getChannelData(0), Number(audio.sampleRate))
    } catch {
      return null
    }
  })()
  envelopeCache.set(src, job)
  if (envelopeCache.size > ENVELOPE_CACHE_MAX) {
    const oldest = envelopeCache.keys().next().value
    if (typeof oldest === 'string') envelopeCache.delete(oldest)
  }
  return job
}

/**
 * 给页面用的入口：拿一段 src + 原词边界，返回修正后的可播区间。
 * 解码/取包络失败（开发者工具、老基础库、音源没了）→ 仍返回 padding 后的原区间，不阻断播放。
 */
export async function refinedWordSegmentOf(src: string, seg: WordSegment): Promise<WordSegment> {
  if (!(seg.endMs > seg.startMs)) return { ...seg }
  try {
    const envelope = await envelopeOf(src)
    if (!envelope || envelope.length === 0) return padWordSegment(seg)
    return refineWordSegmentByEnvelope(seg, envelope)
  } catch {
    return padWordSegment(seg)
  }
}
