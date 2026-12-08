/**
 * ⭐ **逐词时间戳 + 响度包络**（`articles.audios[].timing`）的**纯校验层**。
 *
 * ⚠️ 真正的读写入口是 `article-audio.ts`（它知道按哪个音色写）。这里只做两件事：
 *    · 把任意来源的值规范成 `{ items, frameMs?, levels? }`；
 *    · 保证"两块数据各自可以缺，但至少有一块"。
 *
 * ⚠️⚠️ 两块数据来源不同：
 *   · `items` 来自 TTS 的对齐数据，只有**合成那一刻**才有（管理台生成后写入）；
 *   · `levels` 是**音频自己的属性**，任何时候都能从 mp3 重算（收音频时算）。
 *   绑死（"没有 items 就没有 levels"）会让管理台新增的句子两头都缺 —— 2026-12-08 修过。
 */

export interface ArticleTiming {
  items: { startMs: number; endMs: number }[]
  frameMs?: number
  levels?: number[]
}

/** 只留合法的包络（帧长 > 0、至少一格、每格 0–1）；不合法就是 undefined */
function envelopeOf(
  frameMsRaw: unknown,
  levelsRaw: unknown,
): { frameMs: number; levels: number[] } | undefined {
  const frameMs = Number(frameMsRaw)
  const levels = Array.isArray(levelsRaw)
    ? levelsRaw.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    : []
  return levels.length > 0 && Number.isFinite(frameMs) && frameMs > 0 ? { frameMs, levels } : undefined
}

/**
 * 校验 + 规范化：丢掉非法条目、清理非法包络。
 *
 * ⚠️ 两块**至少有一块**就不是 null —— 只有 items（还没算包络）、
 *    只有 levels（对齐数据缺失，但音频在）都算"有 timing"。
 *
 * ⚠️⚠️ **零长度的词要留下**（`endMs === startMs`），只丢"倒过来"的坏条目。
 *    引擎的对齐偶尔给一个零长度段（实测 fish 的 `are 2.000→2.000`）。
 *    逐词高亮只用 `startMs`；一旦丢掉它，`items.length` 就与词数对不上，
 *    客户端会**整句**退回等分估算 —— 表现是"高亮还是跟不上"，且没有报错。
 */
export function normalizeTiming(raw: unknown): ArticleTiming | null {
  /**
   * ⚠️⚠️ **MySQL 的 JSON 列经驱动回来可能是字符串**（取决于驱动/兼容模式）。
   *    不先 parse 的话 `raw.items` 永远是 undefined ⇒ 一律返回 null。
   */
  let value: unknown = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  const o = (value ?? {}) as { items?: unknown; frameMs?: unknown; levels?: unknown }
  const itemsRaw = Array.isArray(o.items) ? o.items : []
  const items = itemsRaw
    .map((it) => {
      const x = it as { startMs?: unknown; endMs?: unknown }
      return { startMs: Number(x.startMs), endMs: Number(x.endMs) }
    })
    .filter((it) => Number.isFinite(it.startMs) && Number.isFinite(it.endMs) && it.endMs >= it.startMs)

  const envelope = envelopeOf(o.frameMs, o.levels)
  if (items.length === 0 && !envelope) return null
  return envelope ? { items, ...envelope } : { items }
}
