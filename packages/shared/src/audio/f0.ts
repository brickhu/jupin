/**
 * F0（基频）提取 —— 纯函数、零平台依赖。
 *
 * 用途：给「整句语调像不像母语者」提供原料。**不参与实时跟随**：
 * 实时逐词跟随已下线（见 audio/index.ts），这里只做打分后的离线分析。
 *
 * 算法：YIN（差分函数 + 累积均值归一化），再做中值滤波。
 * ⚠️ 输入必须是 16k 单声道、归一化到 [-1, 1] 的 Float32 PCM。
 *    引擎返回的 mp3 要先解码成这个形状（见 apps/server/scripts/score-prosody.ts）。
 */

export interface F0Options {
  /** 采样率，默认 16000 */
  sampleRate?: number
  /** 分析帧长（毫秒），默认 50——至少覆盖 60Hz 的 3 个周期 */
  frameMs?: number
  /** 帧移（毫秒），默认 10 */
  hopMs?: number
  /** 最低基频，默认 60Hz（男声低音也够） */
  minHz?: number
  /** 最高基频，默认 400Hz（覆盖女声/儿童高音） */
  maxHz?: number
  /** YIN 阈值，越小越严格；默认 0.15 */
  threshold?: number
  /** 低于这个 RMS 视为静音/清音；默认 0.008 */
  energyThreshold?: number
}

export interface F0Frame {
  /** 该帧中心时间（毫秒） */
  timeMs: number
  /** 基频；null = 清音/静音/不可靠 */
  f0: number | null
  /** YIN 置信度 0..1 */
  confidence: number
}

const DEFAULTS = {
  sampleRate: 16000,
  frameMs: 50,
  hopMs: 10,
  minHz: 60,
  maxHz: 400,
  threshold: 0.15,
  energyThreshold: 0.008,
} as const

function rmsOf(x: Float32Array, start: number, len: number): number {
  let sum = 0
  for (let i = 0; i < len; i++) {
    const v = x[start + i] as number
    sum += v * v
  }
  return Math.sqrt(sum / Math.max(1, len))
}

/** 中值滤波：去掉单帧的倍频/半频跳变 */
function medianFilter(frames: F0Frame[]): F0Frame[] {
  if (frames.length < 3) return frames
  return frames.map((frame, i) => {
    if (frame.f0 === null) return frame
    const vals: number[] = []
    for (let k = Math.max(0, i - 2); k <= Math.min(frames.length - 1, i + 2); k++) {
      const v = frames[k]?.f0
      if (v !== null && v !== undefined) vals.push(v)
    }
    if (vals.length < 3) return frame
    vals.sort((a, b) => a - b)
    const med = vals[Math.floor(vals.length / 2)] as number
    return { ...frame, f0: med }
  })
}

/**
 * 提取一条 F0 轨迹。
 *
 * @returns 每 hopMs 一帧；清音/静音帧的 f0 为 null。
 */
export function f0Track(samples: Float32Array, options: F0Options = {}): F0Frame[] {
  const sr = options.sampleRate ?? DEFAULTS.sampleRate
  const frame = Math.max(2, Math.round((options.frameMs ?? DEFAULTS.frameMs) * sr / 1000))
  const hop = Math.max(1, Math.round((options.hopMs ?? DEFAULTS.hopMs) * sr / 1000))
  const minHz = options.minHz ?? DEFAULTS.minHz
  const maxHz = options.maxHz ?? DEFAULTS.maxHz
  const threshold = options.threshold ?? DEFAULTS.threshold
  const energyThreshold = options.energyThreshold ?? DEFAULTS.energyThreshold

  if (!Number.isFinite(sr) || sr <= 0) throw new Error('F0: sampleRate 必须是正数')
  if (minHz <= 0 || maxHz <= minHz) throw new Error('F0: minHz / maxHz 不合法')
  if (frame <= Math.ceil(sr / minHz)) {
    throw new Error(`F0: 帧长 ${frame} 必须大于最低基频周期 ${Math.ceil(sr / minHz)}`)
  }

  const minLag = Math.floor(sr / maxHz)
  const maxLag = Math.ceil(sr / minHz)
  const W = frame - maxLag
  if (W < 2) throw new Error('F0: 帧长不足以覆盖最低基频')

  const frames: F0Frame[] = []
  for (let start = 0; start + frame <= samples.length; start += hop) {
    const timeMs = ((start + frame / 2) / sr) * 1000
    const energy = rmsOf(samples, start, frame)
    if (energy < energyThreshold) {
      frames.push({ timeMs, f0: null, confidence: 0 })
      continue
    }

    // 去均值，减少直流偏置对差分的干扰
    let mean = 0
    for (let i = 0; i < frame; i++) mean += samples[start + i] as number
    mean /= frame

    const d = new Float64Array(maxLag + 1)
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0
      for (let i = 0; i < W; i++) {
        const a = (samples[start + i] as number) - mean
        const b = (samples[start + i + tau] as number) - mean
        const diff = a - b
        sum += diff * diff
      }
      d[tau] = sum
    }

    // YIN 累积均值归一化差分
    const cmnd = new Float64Array(maxLag + 1)
    cmnd[0] = 1
    let running = 0
    for (let tau = 1; tau <= maxLag; tau++) {
      running += d[tau] as number
      cmnd[tau] = running === 0 ? 1 : ((d[tau] as number) * tau) / running
    }

    // 先找第一个低于阈值的谷；找不到就取全局最小值
    let bestTau = -1
    for (let tau = Math.max(1, minLag); tau <= maxLag; tau++) {
      if ((cmnd[tau] as number) < threshold) {
        // 局部最低：比左右都低，或已经到边界
        const left = tau === minLag ? Infinity : (cmnd[tau - 1] as number)
        const right = tau === maxLag ? Infinity : (cmnd[tau + 1] as number)
        if ((cmnd[tau] as number) <= left && (cmnd[tau] as number) <= right) {
          bestTau = tau
          break
        }
      }
    }
    if (bestTau < 0) {
      let min = Infinity
      for (let tau = Math.max(1, minLag); tau <= maxLag; tau++) {
        const v = cmnd[tau] as number
        if (v < min) {
          min = v
          bestTau = tau
        }
      }
    }

    if (bestTau <= 0 || (cmnd[bestTau] as number) > 0.35) {
      frames.push({ timeMs, f0: null, confidence: 0 })
      continue
    }

    // 抛物线插值，降低整数 lag 的量化误差
    const y0 = cmnd[bestTau - 1] as number
    const y1 = cmnd[bestTau] as number
    const y2 = bestTau + 1 <= maxLag ? (cmnd[bestTau + 1] as number) : y1
    const denom = 2 * (2 * y1 - y0 - y2)
    const shift = denom === 0 ? 0 : (y2 - y0) / denom
    const tau = bestTau + Math.max(-0.5, Math.min(0.5, shift))
    const f0 = sr / tau

    frames.push({
      timeMs,
      f0: f0 >= minHz && f0 <= maxHz ? f0 : null,
      confidence: Math.max(0, Math.min(1, 1 - y1)),
    })
  }

  return medianFilter(frames)
}

/** 取一条轨迹里所有 voiced 的 F0，按时间排序（供中位数/音域统计） */
export function voicedF0(frames: F0Frame[]): number[] {
  return frames
    .filter((f) => f.f0 !== null && f.confidence >= 0.5)
    .map((f) => f.f0 as number)
    .sort((a, b) => a - b)
}
