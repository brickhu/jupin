/**
 * 整句语调对比 —— 用户 F0 vs 参考标准音 F0。
 *
 * 回答的是：「这句的调调，和母语者/标准音像不像」。
 * 不评音素、不评流利；音素准确度由引擎负责。
 *
 * 三个信号：
 *   ① 音高范围（p90−p10，半音）—— 太平时没有起伏
 *   ② 句末走向（最后 30% 的斜率）—— 该降不降 / 该升不升
 *   ③ 整条曲线形状（DTW 距离）—— 重音/升降的位置像不像
 *
 * ⚠️ 纯函数、零平台依赖；输入是 f0Track() 的结果。
 * ⚠️ 只比较「相对音高」（半音），不比较绝对音高——男女声/设备音量不同不该扣分。
 */
import type { F0Frame } from './f0'

export interface ProsodyScore {
  /** 0–100，保留 1 位 */
  score: number
  /** 曲线形状分 */
  contour: number
  /** 音高范围分 */
  range: number
  /** 句末走向分 */
  final: number
  /** 用户/参考的音高范围（半音） */
  userRange: number
  referenceRange: number
  /** 用户/参考的句末斜率（半音 / 归一化时间） */
  userFinalSlope: number
  referenceFinalSlope: number
  /** 曲线 DTW 距离（半音） */
  distance: number
}

interface Contour {
  values: number[]
  range: number
  finalSlope: number
}

const POINTS = 64
const MIN_VOICED = 6

const clamp100 = (v: number): number => Math.max(0, Math.min(100, v))
const round1 = (v: number): number => Math.round(v * 10) / 10

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
    : (sorted[mid] as number)
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p)))
  return sorted[idx] as number
}

/** 把一条 F0 轨迹压成固定长度的「相对半音」曲线 */
function contourOf(frames: F0Frame[]): Contour | null {
  const voiced = frames
    .filter((f) => f.f0 !== null && f.confidence >= 0.5)
    .map((f) => ({ t: f.timeMs, f0: f.f0 as number }))
  if (voiced.length < MIN_VOICED) return null

  const mid = median(voiced.map((v) => v.f0))
  if (!Number.isFinite(mid) || mid <= 0) return null
  const semis = voiced.map((v) => ({
    t: v.t,
    v: 12 * Math.log2(v.f0 / mid),
  }))
  const t0 = semis[0]?.t as number
  const t1 = semis[semis.length - 1]?.t as number
  if (!(t1 > t0)) return null

  const values: number[] = []
  let j = 0
  for (let i = 0; i < POINTS; i++) {
    const t = t0 + ((t1 - t0) * i) / (POINTS - 1)
    while (j + 1 < semis.length && (semis[j + 1]?.t as number) < t) j++
    const a = semis[j] as { t: number; v: number }
    const b = semis[Math.min(semis.length - 1, j + 1)] as { t: number; v: number }
    const span = b.t - a.t
    const w = span <= 0 ? 0 : Math.max(0, Math.min(1, (t - a.t) / span))
    values.push(a.v + (b.v - a.v) * w)
  }

  const sorted = [...values].sort((a, b) => a - b)
  const range = percentile(sorted, 0.9) - percentile(sorted, 0.1)

  // 最后 30% 的线性回归斜率
  const tailLen = Math.max(3, Math.floor(values.length * 0.3))
  const start = values.length - tailLen
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  for (let i = start; i < values.length; i++) {
    const x = i - start
    const y = values[i] as number
    sx += x
    sy += y
    sxx += x * x
    sxy += x * y
  }
  const n = tailLen
  const denom = n * sxx - sx * sx
  const finalSlope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom

  return { values, range, finalSlope }
}

/** 动态时间规整：两条等长曲线的平均绝对差 */
function dtwDistance(a: number[], b: number[]): number {
  const n = a.length
  const m = b.length
  const dp = new Float64Array((n + 1) * (m + 1))
  const at = (i: number, j: number): number => dp[i * (m + 1) + j] as number
  const set = (i: number, j: number, v: number): void => {
    dp[i * (m + 1) + j] = v
  }
  for (let i = 0; i <= n; i++) set(i, 0, Infinity)
  for (let j = 0; j <= m; j++) set(0, j, Infinity)
  set(0, 0, 0)
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs((a[i - 1] as number) - (b[j - 1] as number))
      set(i, j, cost + Math.min(at(i - 1, j), at(i, j - 1), at(i - 1, j - 1)))
    }
  }
  return at(n, m) / Math.max(1, n + m)
}

/**
 * 对比用户与参考音的整句语调。
 *
 * @returns 任一条轨迹没有足够 voiced 帧时返回 null
 */
export function compareProsody(user: F0Frame[], reference: F0Frame[]): ProsodyScore | null {
  const u = contourOf(user)
  const r = contourOf(reference)
  if (!u || !r) return null

  const distance = dtwDistance(u.values, r.values)
  /**
   * 首版标定值（不是学术常数；真实录音上要按人工听感再标）：
   *
   * · 曲线：1 个半音的平均差 ≈ 20 分；
   * · 音域：只罚「比参考更平」，不罚比参考更宽 ——
   *   母语者也会有夸张的语调，宽不等于错；
   * · 句末：先看方向是否一致，再看坡度差；完全平 vs 参考下降要单独罚。
   */
  const contour = clamp100(100 - distance * 20)

  const minRange = r.range * 0.8
  const range = u.range >= minRange
    ? 100
    : clamp100(100 - (minRange - u.range) * 12)

  const sameDirection = u.finalSlope * r.finalSlope >= 0
  const slopeDiff = Math.abs(u.finalSlope - r.finalSlope)
  const flatAgainstFall = Math.abs(u.finalSlope) < 0.05 && Math.abs(r.finalSlope) > 0.05
  const final = flatAgainstFall
    ? 70
    : sameDirection
      ? clamp100(100 - Math.max(0, slopeDiff - 0.15) * 50)
      : clamp100(100 - slopeDiff * 100 - 20)

  const score = 0.5 * contour + 0.2 * range + 0.3 * final

  return {
    score: round1(clamp100(score)),
    contour: round1(contour),
    range: round1(range),
    final: round1(final),
    userRange: round1(u.range),
    referenceRange: round1(r.range),
    userFinalSlope: round1(u.finalSlope),
    referenceFinalSlope: round1(r.finalSlope),
    distance: round1(distance),
  }
}
