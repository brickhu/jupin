/**
 * ⭐ 出分确认页的音效（2026-12-23 用户定）：按**总分**十档取音，
 * 取代旧版按三维分选 6 条英文人声（very fluent / very accurate …）。
 *
 * 档位与用户给的 10 个文件一一对应（总分 0–100，每 10 分一档）：
 *   0–9 → 第 1 个（01_score_00-09）、10–19 → 第 2 个 … 90–100 → 第 10 个（10_score_90-100）。
 * 取档以**界面显示的一位小数总分**为准（与 `formatScore` 同口径）：
 *   先把原始分四舍五入到 0.1，再向下取十位档 —— 真实 89.96 显示 90.0，落 90–100 档；
 *   89.94 显示 89.9，落 80–89 档；10.0–19.9 都属于第 2 个。
 * ⚠️ 缺分 / 非有限分不播（返回 null / 空串），不能把「还不知道」当成 0 分档。
 * ⚠️ 素材是用户提供的 10 条 WAV（44.1kHz mono），转成 64kbps MP3 进包
 *    （原 WAV 共 ~960KB → ~112KB，内容 / 时长不变；主包有 2 MiB 上限）。
 */
export const SCORE_SOUND_COUNT = 10

/** 与 `assets/score-sound/` 下的 10 个包内文件一一对应（下标 0 = 0–9 分档） */
export const SCORE_SOUND_SRCS = [
  '/assets/score-sound/01_score_00-09.mp3',
  '/assets/score-sound/02_score_10-19.mp3',
  '/assets/score-sound/03_score_20-29.mp3',
  '/assets/score-sound/04_score_30-39.mp3',
  '/assets/score-sound/05_score_40-49.mp3',
  '/assets/score-sound/06_score_50-59.mp3',
  '/assets/score-sound/07_score_60-69.mp3',
  '/assets/score-sound/08_score_70-79.mp3',
  '/assets/score-sound/09_score_80-89.mp3',
  '/assets/score-sound/10_score_90-100.mp3',
] as const

/** 总分 → 0..9 的档位下标；缺分 / 非有限分 ⇒ null */
export function scoreSoundIndex(score: number | null | undefined): number | null {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  const clamped = Math.max(0, Math.min(100, score))
  const shown = Number(clamped.toFixed(1))
  return Math.min(SCORE_SOUND_COUNT - 1, Math.floor(shown / 10))
}

/** 总分 → 包内音效地址；缺分 / 非有限分 ⇒ 空串（不把任意输入拼成路径） */
export function scoreSoundSrcOf(score: number | null | undefined): string {
  const index = scoreSoundIndex(score)
  if (index === null) return ''
  return SCORE_SOUND_SRCS[index] ?? ''
}
