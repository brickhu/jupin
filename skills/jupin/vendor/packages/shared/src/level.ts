/**
 * 句子难度 —— **一个 CEFR 标签**（A1 … C2）。
 *
 * ⚠️⚠️ 2026-12-30 起是「硬特征区间 + System One 区间内选择」：硬特征/区间在 pipeline 的
 *    difficulty-guard 里算；System One 只能在区间内选（choice 的 criteria 只放允许档位）。
 *    用户仍只看到一个标签；**不把硬特征/三个判据分写回数据**，也不再由 LLM 无约束地直接落档。
 *    本文件只负责：标签校验、排序、以及**读旧值时的兼容**。
 *
 * ⚠️ 数据里存的是**标签字符串**（`articles.difficulty = 'B1'`），不是 0–5 的数字：
 *    · 用户看到的就是这个标签；
 *    · 多语言时标签随语言刻度变（英语 A1–C2 / 日语将来 N5–N1），数字含义会漂。
 *
 * ⚠️ 需要**排序/比较**的地方用 `rankOf()`（0..5）；它只是运行期的派生，不落库。
 */
import { CEFR_LEVELS, type ArticleLevel } from './types/content'

export { CEFR_LEVELS }

/** 档位序号（0..5）—— 只给排序 / 匹配用；**不是**数据形状 */
export const LEVEL_RANK: Record<ArticleLevel, number> = {
  A1: 0,
  A2: 1,
  B1: 2,
  B2: 3,
  C1: 4,
  C2: 5,
}

/** 认不出就是 null（绝不默认成某一档） */
export function isLevelLabel(v: unknown): v is ArticleLevel {
  return typeof v === 'string' && (CEFR_LEVELS as readonly string[]).includes(v)
}

/** 标签 → 序号；认不出 null */
export function rankOf(v: unknown): number | null {
  const level = normalizeLevel(v)
  return level === null ? null : LEVEL_RANK[level]
}

/** 序号（0..5）→ 标签；越界 null */
export function levelAtRank(rank: number): ArticleLevel | null {
  return Number.isInteger(rank) && rank >= 0 && rank < CEFR_LEVELS.length
    ? (CEFR_LEVELS[rank] as ArticleLevel)
    : null
}

/** 旧三档 ASCII（CEFR 之前）—— 只为读旧数据，不再往数据里写 */
const LEGACY_LEVEL: Record<string, ArticleLevel> = { easy: 'A2', medium: 'B1', hard: 'B2' }

/**
 * 把任意来源的值收成一个档位标签；认不出就是 null。
 *
 * 认：`'A1'…'C2'`（大小写不敏感）、旧 ASCII（easy/medium/hard）、
 * 以及**旧数据的 0–5 数字**（映射到 A1–C2；只用于读旧库 / 旧 JSON）。
 *
 * ⚠️ 认不出时返回 null，**绝不补默认档位**：编出来的档位比没有更糟。
 */
export function normalizeLevel(v: unknown): ArticleLevel | null {
  if (typeof v === 'number') {
    return Number.isInteger(v) && v >= 0 && v <= 5 ? (CEFR_LEVELS[v] as ArticleLevel) : null
  }
  if (typeof v === 'string') {
    const s = v.trim()
    if (/^[0-5]$/.test(s)) return CEFR_LEVELS[Number(s)] as ArticleLevel
    const upper = s.toUpperCase()
    if ((CEFR_LEVELS as readonly string[]).includes(upper)) return upper as ArticleLevel
    const legacy = LEGACY_LEVEL[s.toLowerCase()]
    if (legacy !== undefined) return legacy
  }
  return null
}

/** 由易到难排一批标签（去重、认不出的丢掉） */
export function sortLevels(levels: readonly ArticleLevel[]): ArticleLevel[] {
  return [...new Set(levels)].sort((a, b) => LEVEL_RANK[a] - LEVEL_RANK[b])
}
