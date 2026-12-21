/**
 * ⭐ **从当前句的 TTS 标准音里算出"这个词那一段"**（首页浏览态短按单词的首选音源）。
 *
 * 标准音已在本地（`playItemInfo.audio.src` 是 `ensureLocalAudio` 的结果），
 * 逐词边界来自 TTS 对齐的 `detail.audio.timing.items`（`buildInfo` 把它带成
 * `PlayItemInfo.timing.ends`）。符合条件时直接切片播放，不查词典、不等网络。
 *
 * ⚠️ 任何一处对不上（没音频 / 没时间戳 / 词数对不上 / 下标越界）都返回 null，
 *    调用方据此回退到词典发音链路（静态词典音频 → 有道直连 → 微信 TTS）。
 */

export interface WordSegmentInfo {
  audio?: { src?: string | null; durationMs?: number | null } | null
  timing?: { starts?: number[] | null; ends?: number[] | null } | null
  words?: string[] | null
}

export interface WordSegment {
  src: string
  startMs: number
  endMs: number
}

/**
 * 第 `wi` 个词在标准音里的区间。
 * 词尾优先用 TTS 对齐的 `endMs`；缺省按"下一词起点 → 音频时长 → +600ms"兜底。
 */
export function wordSegmentOf(
  info: WordSegmentInfo | null | undefined,
  wi: number,
): WordSegment | null {
  const src = String(info?.audio?.src ?? '')
  if (!src) return null

  const starts = info?.timing?.starts
  if (!Array.isArray(starts) || starts.length === 0) return null
  const words = info?.words
  /** 时间戳按整句的词切；词数对不上时不猜下标（会念到别的词） */
  if (Array.isArray(words) && words.length > 0 && words.length !== starts.length) return null
  if (!Number.isInteger(wi) || wi < 0 || wi >= starts.length) return null

  const startMs = Number(starts[wi])
  if (!Number.isFinite(startMs) || startMs < 0) return null
  const durationMs = Number(info?.audio?.durationMs) || 0

  const ends = info?.timing?.ends
  let endMs = Array.isArray(ends) ? Number(ends[wi]) : NaN
  if (!Number.isFinite(endMs) || endMs <= startMs) {
    const next = wi + 1 < starts.length ? Number(starts[wi + 1]) : NaN
    endMs = Number.isFinite(next) ? next : NaN
  }
  if (!Number.isFinite(endMs) || endMs <= startMs) {
    endMs = durationMs > startMs ? durationMs : startMs + 600
  }
  if (durationMs > 0 && endMs > durationMs) endMs = durationMs
  if (!(endMs > startMs)) return null

  return { src, startMs: Math.round(startMs), endMs: Math.round(endMs) }
}
