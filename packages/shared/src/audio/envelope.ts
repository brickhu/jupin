/**
 * ⭐ **响度包络** —— 原声播放时底部那团多色渐变光的明暗跟它走。
 *
 * 形状：每 `frameMs` 毫秒一格，0–1（按 95 分位归一化）。落库时与逐词时间戳
 * 一起放在 `articles.timing`（见 server 的 services/article-timing.ts）。
 *
 * ⚠️ 归一化用 **95 分位**（不是最大值）：一次开口爆音会把整句压暗。
 *
 * ⚠️⚠️ **包络是音频自己的属性，与逐词时间戳无关** —— 这是把它做成独立纯函数的理由：
 *    没有 TTS 对齐数据时，逐词高亮可以退回"按时长等分"，但明暗不该跟着一起消失
 *    （否则用户听到的就是"声音在放、光在自顾自呼吸"）。
 *
 * 纯函数、零平台依赖（见本目录说明）：输入 **16kHz / 16bit / 单声道** 裸 PCM。
 */
import { AUDIO_SPEC } from '../constants/index'
import { samplesFromPcm16 } from './level'

/** 一格多少毫秒 —— 与端侧 `lib/player.ts` 反查包络时的帧长必须是同一个数 */
export const ENVELOPE_FRAME_MS = 100

/** 落库 / 落文件的形状（与 `ArticleTimingResponse` 的包络那两列同形） */
export interface Envelope {
  frameMs: number
  levels: number[]
}

/**
 * 16bit PCM → 每帧 RMS，按 95 分位归一化到 0–1（保留两位小数）。
 *
 * ⚠️ 空 PCM 返回**空数组**（调用方据此判定"没有包络"），而不是一串 0 ——
 *    那会画出一段"有包络但全黑"的假数据。
 */
export function levelsOfPcm16(pcm: Uint8Array, frameMs: number = ENVELOPE_FRAME_MS): number[] {
  const samples = samplesFromPcm16(pcm)
  const per = Math.max(1, Math.round((AUDIO_SPEC.sampleRate * frameMs) / 1000))
  if (samples.length === 0) return []

  const rms: number[] = []
  for (let start = 0; start < samples.length; start += per) {
    const end = Math.min(samples.length, start + per)
    let sum = 0
    for (let i = start; i < end; i++) {
      const v = samples[i] as number
      sum += v * v
    }
    rms.push(Math.sqrt(sum / Math.max(1, end - start)))
  }

  const sorted = [...rms].sort((a, b) => a - b)
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
  let scale = p95
  if (!(scale > 0)) {
    /** 全静音：不能除 0，也不能把噪声放大成整屏亮 —— 用一个极小的分母兜住 */
    let peak = 0
    for (const v of rms) if (v > peak) peak = v
    scale = peak > 0 ? peak : 1e-6
  }
  return rms.map((v) => Math.round(Math.min(1, v / scale) * 100) / 100)
}

/** PCM → 完整包络（`frameMs` + `levels`）—— 落库时用的就是这两个字段 */
export function envelopeOfPcm16(pcm: Uint8Array, frameMs: number = ENVELOPE_FRAME_MS): Envelope {
  return { frameMs, levels: levelsOfPcm16(pcm, frameMs) }
}
