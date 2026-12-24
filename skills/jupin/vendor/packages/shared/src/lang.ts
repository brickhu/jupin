/**
 * ⭐ **语言骨架**（2026-12-08 用户定）：`lang` 是一等维度，但只留**真的会随语言变**的东西。
 *
 * 现在只有 `en`；加第二门语言时只加一条 profile，**不改 schema**。
 * ⚠️ 硬规矩：业务代码里不许出现 `if (lang === 'ja')` —— 一律经过这里。
 * ⚠️ 认不出的 lang **抛错**（不回退 `en`）：静默回退会让外语内容按英语切词/配音，且没有任何报错。
 */
import { CEFR_LEVELS } from './types/content'
import { DEFAULT_VOICE_BY_LANG, VOICES } from './voices'
import { plainWordsOf } from './tokenize'

export const LANGS = ['en'] as const
export type LangTag = (typeof LANGS)[number]

/** 没有 `lang` 字段的老内容 = 英语 */
export const DEFAULT_LANG: LangTag = 'en'

export interface LangProfile {
  tag: LangTag
  /** 展示名（设置页 / 标签） */
  label: string
  /** 难度刻度：数据里只存标签；顺序、校验、文案都从这里取 */
  level: { scale: 'cefr'; labels: readonly string[] }
  /** 这门语言可用的 TTS 音色 id（`ArticleAudioRecord.voice` 的合法值） */
  voices: readonly string[]
  /** 基础朗读单元的切词（与评分引擎对齐的锚点；第二门语言时换实现） */
  tokenize: (text: string) => string[]
}

export const LANG_PROFILES: Record<LangTag, LangProfile> = {
  en: {
    tag: 'en',
    label: '英语',
    level: { scale: 'cefr', labels: CEFR_LEVELS },
    voices: VOICES.filter((v) => v.lang === 'en').map((v) => v.id),
    tokenize: plainWordsOf,
  },
}

/** 认不出就是 null（入库前用它校验客户端传来的 lang） */
export function normalizeLang(v: unknown): LangTag | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return (LANGS as readonly string[]).includes(s) ? (s as LangTag) : null
}

/** 取语言档案；认不出**抛错**（见文件头） */
export function profileOf(lang: string): LangProfile {
  const tag = normalizeLang(lang)
  if (!tag) throw new Error('未知语言：' + String(lang))
  return LANG_PROFILES[tag]
}

/** 这门语言的默认音色 */
export function defaultVoiceOf(lang: LangTag): string {
  return DEFAULT_VOICE_BY_LANG[lang]
}
