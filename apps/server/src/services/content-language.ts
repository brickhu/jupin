import { nonEnglishContentOf, transcriptCompareKeysOf } from '@jushuo/shared'
import { detectAll } from 'tinyld'

/**
 * ⭐ ASR 内容硬门槛（2026-12-25 定）—— 在归一化后相似度判定之前先拒绝：
 *   1. 非拉丁文字（中文 / 日英假名 / 韩文 / 俄文等）⇒ 拒绝；
 *   2. 拉丁字母但整段被语言识别判为非英文（法 / 西 / 德等）⇒ 拒绝。
 * 例外：转写归一后的 token 至少一半能对上英文原文（短英文句、数字/百分比写法差异、
 * 少量英文词误听时语言识别可能误判）⇒ 放行到相似度阶段再判。
 */
export interface LanguageRejection {
  detail: string
}

/** 词级对齐之外的“非英文文字”片段提示：展示片段最多 20 字符，其余省略 */
export function nonEnglishDetail(text: string): string {
  const chars = Array.from(text)
  const shown = chars.length > 20 ? chars.slice(0, 20).join('') + '…' : chars.join('')
  return `检测到非英文内容「${shown}」，请用英语朗读`
}

function latinLanguageRejectionOf(transcript: string): string | null {
  const text = String(transcript ?? '').normalize('NFKC').trim()
  if (!text) return null
  const top = detectAll(text)[0]
  if (!top || !top.lang || top.lang === 'en' || top.lang === 'und') return null
  return `检测到非英文内容，请用英语朗读`
}

/** 在归一化 + 相似度比较之前运行的硬门槛；null = 通过语言检查。 */
export function languageGateOf(transcript: string, refText: string): LanguageRejection | null {
  const nonLatin = nonEnglishContentOf(transcript)
  if (nonLatin) return { detail: nonEnglishDetail(nonLatin) }

  const text = String(transcript ?? '').normalize('NFKC').trim()
  if (!text) return null
  /** 归一键与英文原文有足够重叠（含数字/百分比等价写法）⇒ 视为在读英文原文，不因语言识别误判拦截 */
  const refKeys = new Set(transcriptCompareKeysOf(refText))
  const keys = transcriptCompareKeysOf(transcript)
  const overlap = keys.length === 0 ? 0 : keys.filter((k) => refKeys.has(k)).length / keys.length
  if (keys.length > 0 && overlap >= 0.5) return null

  const detail = latinLanguageRejectionOf(transcript)
  return detail ? { detail } : null
}
