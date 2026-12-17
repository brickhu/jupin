import { INSTRUCTION_MAX, instructionProblem, normalizeInstruction } from './instruction'

/**
 * ⭐ 标准音的演绎风格（2026-12-17 用户定）：
 *    共鸣标签决定**整体风格**；LLM 只挑 0–2 个强调词；机器拼成最终 instruction。
 *
 * ⚠️ 不让 LLM 自由写整段指令的原因：它擅长读懂句意、挑重点，但写出来的
 *    “情绪/语速/停顿”每次形状不同，而且容易把整句一律拖慢。
 *    这里只保留可控的演绎风格模板，具体强调位置由强调词决定。
 */
export type VoiceStyleId =
  | 'energize'
  | 'soothe'
  | 'reflect'
  | 'explain'
  | 'punch'
  | 'playful'
  | 'neutral'

/** 每一种风格的固定英文底稿（必须是合法 instruction：≤上限、不得撞黑名单） */
export const VOICE_STYLE_PROMPTS: Record<VoiceStyleId, string> = {
  energize: 'Energetic and driving, with a confident rhythm.',
  soothe: 'Gentle, warm and intimate, with a relaxed rhythm.',
  reflect: 'Calm, reflective and measured, giving the main idea room.',
  explain: 'Clear and measured, like a thoughtful explanation.',
  punch: 'Direct, blunt and weighty, with a restrained rhythm.',
  playful: 'Light, playful and conversational, with a lively rhythm.',
  neutral: 'Natural, engaging, with expressive intonation.',
}

/** 共鸣标签 → 演绎风格。没有命中可用的共鸣标签时回退中性。 */
const STYLE_BY_TAG: Record<string, VoiceStyleId> = {
  燃: 'energize',
  成长: 'energize',
  自由: 'energize',
  治愈: 'soothe',
  爱: 'soothe',
  孤独: 'soothe',
  通透: 'reflect',
  智慧: 'reflect',
  时间: 'reflect',
  认知: 'explain',
  扎心: 'punch',
  幽默: 'playful',
}

export function voiceStyleOf(tags: unknown): VoiceStyleId {
  if (!Array.isArray(tags)) return 'neutral'
  for (const raw of tags) {
    const id = STYLE_BY_TAG[String(raw ?? '').trim()]
    if (id) return id
  }
  return 'neutral'
}

/**
 * 收下 LLM 挑的强调词：最多 2 个，必须逐字出现在正文里（忽略大小写找，
 * 返回值用正文里的原大小写），去重、去掉首尾引号和句末标点。
 */
export function normalizeEmphasis(text: string, raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const source = String(text ?? '')
  const out: string[] = []
  for (const value of raw) {
    if (out.length >= 2) break
    if (typeof value !== 'string') continue
    let term = value.trim().replace(/[.。!！?？;；:：,，]+$/, '')
    term = term
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .replace(/[.。!！?？;；:：,，]+$/, '')
    if (!term || term.length > 32 || !/[A-Za-z]/.test(term)) continue
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = new RegExp('(^|[^A-Za-z])(' + escaped + ')(?![A-Za-z])', 'i').exec(source)
    if (!m) continue
    const exact = m[2] as string
    if (out.some((x) => x.toLowerCase() === exact.toLowerCase())) continue
    out.push(exact)
  }
  return out
}

/**
 * 机器拼装 instruction：标签→风格底稿 + 每个强调词一句「停顿并重读」。
 * 超长或撞黑名单的强调句直接舍弃（底稿本身永远合法）。
 */
export function buildSpeechInstruction(text: string, tags: unknown, emphasis: unknown): string {
  const style = voiceStyleOf(tags)
  const base = VOICE_STYLE_PROMPTS[style]
  const terms = normalizeEmphasis(text, emphasis)
  let out = base
  for (let i = 0; i < terms.length; i++) {
    const term = JSON.stringify(terms[i])
    /** 这套措辞是实测能触发停顿/重音的版本；「briefly / stress it」太弱，Qwen 会忽略 */
    const clause = i === 0
      ? 'Take a short pause before ' + term + ' and stress it.'
      : 'Pause noticeably before ' + term + ' and put strong emphasis on those words.'
    const next = out + ' ' + clause
    if (next.length > INSTRUCTION_MAX || instructionProblem(next)) continue
    out = next
  }
  return normalizeInstruction(out) ?? base
}
