#!/usr/bin/env node
/**
 * 生成首页「背景乐电台」的循环纯音乐（B306）。
 *
 *   node tools/generate-radio-loop.mjs
 *
 * 输出：apps/miniprogram/src/assets/radio-loop.mp3
 *
 * 素材是**脚本自己合成的环境垫乐**（正弦泛音 + 很轻的玻璃音 + 混响），没有第三方采样，
 * 不必谈授权。24 秒无缝循环，22050Hz 单声道 64kbps ≈ 190KB。
 *
 * ⚠️ 所有振荡器的频率都量化成「每 24 秒整数个周期」：
 *    这样循环点前后的波形相位天然接得上（否则 `sin(2πf·t)` 在 t=24 会跳一下）。
 * ⚠️ 混响用**环形卷积**（尾巴绕回开头），不把最后 3 秒裁掉 —— 裁掉循环点就会「断一口气」。
 * 只是重新出素材时才需要跑；平时改音量 / 开关不动这个文件。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'apps/miniprogram/src/assets/radio-loop.mp3')

const SR = 22050
const SECONDS = 24
const N = SR * SECONDS
const TAU = Math.PI * 2

/** 稳定随机（只用来做混响冲激），每次出同一份素材 */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12)
/** ⚠️ 量化到 1/SECONDS Hz 的整数倍 —— 循环点的相位才连续 */
const loopHz = (hz) => Math.round(hz * SECONDS) / SECONDS

/** 四句、每句 6 秒：Dmaj9 → Bm9 → Gmaj7 → A6/9（柔和的流行/环境走向） */
const CHORDS = [
  { start: 0, notes: [50, 57, 66, 73, 76] }, // D3 A3 F#4 C#5 E5
  { start: 6, notes: [47, 54, 62, 69, 73] }, // B2 F#3 D4 A4 C#5
  { start: 12, notes: [43, 50, 59, 66, 71] }, // G2 D3 B3 F#4 B4
  { start: 18, notes: [45, 52, 61, 66, 71] }, // A2 E3 C#4 F#4 B4
]

const dry = new Float64Array(N)

/** 往环形缓冲里的 index 处加一个采样 */
function addAt(i, v) {
  dry[((i % N) + N) % N] += v
}

/**
 * 柔和铺底：每条和弦音在它所属的 6 秒段内「慢起慢收」。
 * 窗口 8.4s、相邻和弦重叠 2.4s；sin² + cos² 的互补让两段交叉处能量是平的。
 */
function addPad() {
  const WINDOW = 8.4
  for (let c = 0; c < CHORDS.length; c += 1) {
    const chord = CHORDS[c]
    for (let n = 0; n < chord.notes.length; n += 1) {
      const f = loopHz(midiHz(chord.notes[n]))
      /** 低音沉一点、高音收一点，避免盖住人声/显得刺 */
      const weight = [1, 0.9, 0.6, 0.42, 0.32][n] ?? 0.35
      const startSec = chord.start - 1.2
      const start = Math.round(startSec * SR)
      const len = Math.round(WINDOW * SR)
      /** 两个轻微失谐的振荡器 + 一点二次/三次泛音 */
      const f2 = loopHz(f * 2 ** (2.2 / 1200))
      const f3 = loopHz(f * 2 ** (-2.2 / 1200))
      for (let j = 0; j < len; j += 1) {
        const idx = start + j
        const u = j / len
        const env = Math.sin(Math.PI * u) ** 2
        const t = (((idx % N) + N) % N) / SR
        const lfo = 0.78 + 0.22 * Math.sin((TAU * t) / 12 + c * 1.3 + n * 0.7)
        const x =
          Math.sin(TAU * f * t) +
          0.42 * Math.sin(TAU * f2 * t + 0.5) +
          0.42 * Math.sin(TAU * f3 * t + 1.1) +
          0.13 * Math.sin(TAU * loopHz(f * 2) * t + 0.3) +
          0.05 * Math.sin(TAU * loopHz(f * 3) * t + 1.7)
        addAt(idx, x * env * lfo * weight * 0.055)
      }
    }
  }
}

/** 很轻的「玻璃音」：每个和弦 4 颗慢慢衰减的拨音，只用和弦内的音 */
function addGlass() {
  const EVENTS = [
    [0.55, 78],
    [1.85, 76],
    [3.15, 74],
    [4.55, 78],
    [6.55, 76],
    [7.85, 73],
    [9.15, 71],
    [10.55, 73],
    [12.55, 74],
    [13.85, 71],
    [15.15, 69],
    [16.55, 74],
    [18.55, 76],
    [19.85, 73],
    [21.15, 76],
    [22.55, 81],
  ]
  const LEN = 4.2
  for (const [startSec, midi] of EVENTS) {
    const f = loopHz(midiHz(midi))
    const start = Math.round(startSec * SR)
    const len = Math.round(LEN * SR)
    for (let j = 0; j < len; j += 1) {
      const t = j / SR
      const attack = Math.min(1, t / 0.012)
      const decay = Math.exp(-t / 1.05)
      const idx = start + j
      const wt = (((idx % N) + N) % N) / SR
      const x =
        Math.sin(TAU * f * wt) +
        0.22 * Math.sin(TAU * loopHz(f * 2) * wt + 0.4) +
        0.08 * Math.sin(TAU * loopHz(f * 3) * wt)
      addAt(idx, x * attack * decay * 0.022)
    }
  }
}

/** 迭代 FFT（原地，radix-2） */
function fft(re, im, invert) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((invert ? 2 : -2) * Math.PI) / len
    const wRe = Math.cos(ang)
    const wIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      const half = len >> 1
      for (let j = 0; j < half; j += 1) {
        const ai = i + j
        const bi = ai + half
        const vRe = re[bi] * curRe - im[bi] * curIm
        const vIm = re[bi] * curIm + im[bi] * curRe
        re[bi] = re[ai] - vRe
        im[bi] = im[ai] - vIm
        re[ai] += vRe
        im[ai] += vIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
  if (invert) for (let i = 0; i < n; i += 1) re[i] /= n
}

/** 环形卷积：长度 N + IR 的线性卷积结果里，超出 N 的尾巴折回开头 */
function addReverb() {
  const irSec = 3.0
  const irN = Math.round(irSec * SR)
  const ir = new Float64Array(irN)
  const rand = rng(20261218)
  let lp = 0
  for (let i = 0; i < irN; i += 1) {
    const t = i / SR
    const noise = rand() * 2 - 1
    lp += 0.22 * (noise - lp)
    /** 衰减的柔化噪声；头 25ms 留空，听感像空间而不是回声 */
    ir[i] = i < SR * 0.025 ? 0 : lp * Math.exp(-t / 0.62)
  }
  let fftN = 1
  while (fftN < N + irN) fftN <<= 1
  const aRe = new Float64Array(fftN)
  const aIm = new Float64Array(fftN)
  const bRe = new Float64Array(fftN)
  const bIm = new Float64Array(fftN)
  aRe.set(dry)
  bRe.set(ir)
  fft(aRe, aIm, false)
  fft(bRe, bIm, false)
  for (let i = 0; i < fftN; i += 1) {
    const r = aRe[i] * bRe[i] - aIm[i] * bIm[i]
    const im = aRe[i] * bIm[i] + aIm[i] * bRe[i]
    aRe[i] = r
    aIm[i] = im
  }
  fft(aRe, aIm, true)

  const wet = new Float64Array(N)
  for (let i = 0; i < N + irN; i += 1) wet[i % N] += aRe[i]
  let drySq = 0
  let wetSq = 0
  for (let i = 0; i < N; i += 1) {
    drySq += dry[i] * dry[i]
    wetSq += wet[i] * wet[i]
  }
  const wetGain = 0.38 * Math.sqrt(drySq / Math.max(1e-12, wetSq))
  for (let i = 0; i < N; i += 1) dry[i] += wet[i] * wetGain
}

function normalize() {
  let sumSq = 0
  let peak = 0
  for (let i = 0; i < N; i += 1) {
    sumSq += dry[i] * dry[i]
    peak = Math.max(peak, Math.abs(dry[i]))
  }
  const rms = Math.sqrt(sumSq / N)
  /** 目标：均方根 −22 dBFS、峰值不超过 −3 dBFS（文件本身就很轻，后面 WebAudio 还会再乘基准音量） */
  let gain = 10 ** (-22 / 20) / rms
  if (peak * gain > 10 ** (-3 / 20)) gain = 10 ** (-3 / 20) / peak
  for (let i = 0; i < N; i += 1) dry[i] *= gain
  console.log(`[radio] rms=${(20 * Math.log10(rms * gain)).toFixed(1)}dBFS peak=${(20 * Math.log10(peak * gain)).toFixed(1)}dBFS`)
}

function writeWav(path) {
  const bytes = 44 + N * 2
  const buf = Buffer.alloc(bytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(bytes - 8, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(SR, 24)
  buf.writeUInt32LE(SR * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(N * 2, 40)
  for (let i = 0; i < N; i += 1) {
    const v = Math.max(-1, Math.min(1, dry[i]))
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  writeFileSync(path, buf)
}

addPad()
addGlass()
addReverb()
normalize()

const wav = join(tmpdir(), 'jushuo-radio-loop.wav')
writeWav(wav)
mkdirSync(dirname(OUT), { recursive: true })
execFileSync(
  'ffmpeg',
  ['-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '64k', '-ar', String(SR), '-ac', '1', OUT],
  { stdio: 'inherit' },
)
console.log('[radio] wrote', OUT, `${(statSync(OUT).size / 1024).toFixed(1)} KB`)
