/**
 * ⭐ **SM-2 记忆曲线** —— 生词本复习的调度算法（prd §7.12）。
 *
 * 为什么是 SM-2 而不是 FSRS：
 *   · 只需要「对 / 错 + 用时」这一档信号，SM-2 就是为这种卡片设计的；
 *   · 全部是纯函数、可单测、可解释（用户问"为什么 6 天后"能答上来）；
 *   · FSRS 要一套训练好的权重，我们还没有真实复习数据可调。
 *
 * ⚠️ **这里不碰数据库、不碰时间**：传入 `nowMs` 由调用方给，
 *    这样服务端与单测用的是同一个时刻，不会两次 `Date.now()` 差几毫秒。
 *
 * ⚠️ 存储层的 `ease` 存的是 **×100 的整数**（250 = 2.5）——
 *    浮点在 MySQL / JSON / 端侧之间来回转换会有 `2.4999999` 这种尾巴，
 *    而它最终会变成"间隔少一天"。换算在 services/vocab.ts 里做，这里只收小数。
 */

/** SM-2 的初始难度因子 */
export const SRS_DEFAULT_EASE = 2.5
/** 难度因子下限（SM-2 原版就是 1.3，低于它间隔会几乎不增长） */
export const SRS_MIN_EASE = 1.3
/**
 * 难度因子上限 —— SM-2 原版没有上限，但答得越顺 ease 越大，
 * 连续答对十几次后间隔会膨胀到几年（对生词本没有意义）。
 * 3.0 对应"最多每答对一次间隔 ×3"，已经足够激进。
 */
export const SRS_MAX_EASE = 3.0

/** 答对且 ≤ 这个用时：质量 5（脱口而出） */
export const SRS_FAST_MS = 4_000
/** 答对但 ≤ 这个用时：质量 4（想了一下） */
export const SRS_STEADY_MS = 10_000

const MS_PER_DAY = 86_400_000

/** 一个词的记忆状态（与 `vocab_words` 的列一一对应） */
export interface SrsState {
  /** 难度因子，小数形式（1.3 – 3.0） */
  ease: number
  /** 当前间隔（天）；0 = 还没复习过 */
  intervalDays: number
  /** 连续答对次数（答错归零） */
  repetitions: number
  /** 累计答错次数 */
  lapses: number
}

/** 新词的初始状态 —— 第一次复习按「1 天」排 */
export const SRS_INITIAL: SrsState = {
  ease: SRS_DEFAULT_EASE,
  intervalDays: 0,
  repetitions: 0,
  lapses: 0,
}

/**
 * ⭐ **一次答题的质量分**（SM-2 的 0–5）。
 *
 * 我们用三档，而不是让用户自评五档：
 *   · 答错 → 1；
 *   · 答对但慢 → 3；
 *   · 答对且正常 → 4；
 *   · 答对且很快 → 5。
 *
 * ⚠️ 用时缺失 / 非法时按「正常」处理（4），不要当成 0 秒 ——
 *    那会让每一次正常答题都被判成"脱口而出"，间隔膨胀得比真实水平快。
 */
export function srsQualityOf(correct: boolean, elapsedMs?: number): number {
  if (!correct) return 1
  if (!Number.isFinite(elapsedMs)) return 4
  const ms = Math.max(0, Number(elapsedMs))
  if (ms <= SRS_FAST_MS) return 5
  if (ms <= SRS_STEADY_MS) return 4
  return 3
}

function clampEase(ease: number): number {
  const n = Number.isFinite(ease) ? ease : SRS_DEFAULT_EASE
  return Math.min(SRS_MAX_EASE, Math.max(SRS_MIN_EASE, Math.round(n * 100) / 100))
}

/**
 * ⭐ **按 SM-2 算出下一次状态**。
 *
 * 原版顺序（不能反）：
 *   ① 先按**旧的** ease 算间隔（`I(n) = I(n-1) × EF`）；
 *   ② 再按这次质量更新 ease。
 * 反过来的话，答对一次会被"下一次的 ease"提前放大间隔，节奏整体偏快。
 *
 * @param prev 当前状态
 * @param quality 0–5（用 `srsQualityOf` 得到）
 * @param nowMs 本次答题时刻（毫秒）
 */
export function srsNext(
  prev: SrsState,
  quality: number,
  nowMs: number,
): { state: SrsState; dueAt: number; quality: number } {
  if (!Number.isFinite(nowMs)) throw new Error('srsNext 需要合法的 nowMs')
  const q = Math.min(5, Math.max(0, Number.isFinite(quality) ? quality : 4))
  const oldEase = clampEase(prev.ease)

  let { intervalDays, repetitions, lapses } = prev
  if (q < 3) {
    repetitions = 0
    intervalDays = 1
    lapses += 1
  } else {
    repetitions += 1
    if (repetitions === 1) intervalDays = 1
    else if (repetitions === 2) intervalDays = 6
    else intervalDays = Math.max(1, Math.round(Math.max(0, intervalDays) * oldEase))
  }

  /** SM-2 的 ease 更新公式（q=5 加 0.1、q=4 不变、越低减得越多） */
  const easeDelta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)
  const ease = clampEase(oldEase + easeDelta)

  return {
    state: { ease, intervalDays, repetitions, lapses },
    dueAt: nowMs + Math.max(1, intervalDays) * MS_PER_DAY,
    quality: q,
  }
}

/** 存库用：2.5 → 250；读出来再 / 100 */
export function easeToStored(ease: number): number {
  return Math.round(clampEase(ease) * 100)
}

/** 存库值 → 小数；脏数据（负数 / NaN）按默认值兜底 */
export function easeFromStored(stored: number): number {
  return Number.isFinite(stored) && stored > 0 ? stored / 100 : SRS_DEFAULT_EASE
}
