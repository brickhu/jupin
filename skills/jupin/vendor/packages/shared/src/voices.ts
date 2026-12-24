/**
 * ⭐ **发音角色 = TTS 引擎音色**（2026-12-08 用户定：不造角色名，直接用引擎音色信息）。
 *
 * ⚠️ 音色 id 就是**引擎音色名**，会被存进 `articles.audios[].voice` 与将来的 `users.voice_id`：
 *    换 TTS 厂商 = 一套新 id（老数据仍能读，用户偏好要迁移）——这是"直接用引擎音色"的代价。
 * ⚠️ 口音只是音色的**属性**（展示用），不是选择键；用户选的是音色本身。
 */
import type { LangTag } from './lang'

export interface VoiceInfo {
  /** 引擎音色 id（存库的值） */
  id: string
  /** 展示名 */
  label: string
  lang: LangTag
  accent: 'us' | 'uk' | null
}

export const VOICES: readonly VoiceInfo[] = [
  { id: 'Donna_v3.1', label: 'Donna', lang: 'en', accent: 'us' },
  { id: 'Eric_v3.1', label: 'Eric', lang: 'en', accent: 'uk' },
]

/** 每门语言的默认音色 —— 用户没选 / 句子缺该音色时的回退终点 */
export const DEFAULT_VOICE_BY_LANG: Record<LangTag, string> = {
  en: 'Donna_v3.1',
}

export function voiceOf(id: string): VoiceInfo | null {
  return VOICES.find((v) => v.id === id) ?? null
}
