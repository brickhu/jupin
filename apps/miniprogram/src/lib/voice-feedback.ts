import type { ScoreParts } from '@jushuo/shared'

/**
 * ⭐ 出分确认页的人声反馈 + 面板文字 —— 6 个类别（用户 2026-12-17 定）。
 *
 * 判据只看三项维度原始分（standard / accuracy / fluency）：
 *   1. 三项都 ≥90 → excellence（💯 太惊艳了！）
 *   2. 三项都 <40 → keep-it-up（💪 继续加油！）
 *   3. 三项都 <60 → not-bad（👏 还不错！）
 *   4. 其余取最高的一维 → impressive-accent / very-accurate / very-fluent
 * 同分按「地道 → 精准 → 流利」固定顺序取第一个（稳定，不随机）。
 *
 * ⚠️ 「全部」条件要求三个维度都有有限数；缺分时只按已有维度的最高分，不猜。
 * ⚠️ 与是否首次挑战 / 是否刷新最佳无关 —— 旧的 first / newhigh / keep 九选一规则作废。
 */
export const VOICE_FEEDBACK_DIMENSIONS = ['standard', 'accuracy', 'fluency'] as const
export type VoiceFeedbackDimension = (typeof VOICE_FEEDBACK_DIMENSIONS)[number]

export const VOICE_FEEDBACK_KEYS = [
  'excellence',
  'impressive-accent',
  'very-fluent',
  'very-accurate',
  'not-bad',
  'keep-it-up',
] as const
export type VoiceFeedbackKey = (typeof VOICE_FEEDBACK_KEYS)[number]

/** 面板上替代「👍 第N次挑战」的那一行：emoji 与文案分开，方便保持原来的字号层级 */
export interface VoiceFeedbackCopy {
  emoji: string
  text: string
}
export interface VoiceFeedback extends VoiceFeedbackCopy {
  key: VoiceFeedbackKey
}

const COPY: Record<VoiceFeedbackKey, VoiceFeedbackCopy> = {
  excellence: { emoji: '💯', text: '太惊艳了！' },
  'impressive-accent': { emoji: '👍', text: '口音很地道！' },
  'very-fluent': { emoji: '👍', text: '很流利！' },
  'very-accurate': { emoji: '👍', text: '很精准！' },
  'not-bad': { emoji: '👏', text: '还不错！' },
  'keep-it-up': { emoji: '💪', text: '继续加油！' },
}

const HIGHEST_KEY: Record<VoiceFeedbackDimension, VoiceFeedbackKey> = {
  standard: 'impressive-accent',
  accuracy: 'very-accurate',
  fluency: 'very-fluent',
}

const VALID_KEYS = new Set<string>(VOICE_FEEDBACK_KEYS)

/** 三维分 → 本次反馈（没有人声 / 没有可判定的分数时返回 null） */
export function voiceFeedbackOf(
  parts?: Partial<Pick<ScoreParts, VoiceFeedbackDimension>> | null,
): VoiceFeedback | null {
  let highest: { dimension: VoiceFeedbackDimension; value: number } | null = null
  const values: number[] = []
  for (const dimension of VOICE_FEEDBACK_DIMENSIONS) {
    const value = parts?.[dimension]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    values.push(value)
    if (!highest || value > highest.value) highest = { dimension, value }
  }
  if (!highest) return null

  let key: VoiceFeedbackKey
  if (values.length === VOICE_FEEDBACK_DIMENSIONS.length && Math.min(...values) >= 90) {
    key = 'excellence'
  } else if (values.length === VOICE_FEEDBACK_DIMENSIONS.length && Math.max(...values) < 40) {
    key = 'keep-it-up'
  } else if (values.length === VOICE_FEEDBACK_DIMENSIONS.length && Math.max(...values) < 60) {
    key = 'not-bad'
  } else {
    key = HIGHEST_KEY[highest.dimension]
  }
  return { key, ...COPY[key] }
}

/** key → 包内音频地址；未知 key 返回空串（不把任意输入拼成路径） */
export function voiceFeedbackSrcOf(key?: string | null): string {
  if (!key || !VALID_KEYS.has(key)) return ''
  return '/assets/voice-feedback/' + key + '.mp3'
}
