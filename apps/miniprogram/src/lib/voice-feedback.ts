import type { ScoreParts } from '@jushuo/shared'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐ 出分确认页顶部的中文点评 —— 6 个类别（用户 2026-12-17 定）。
 *
 * 判据只看三项维度原始分（standard / accuracy / fluency）：
 *   1. 三项都 ≥90 → excellence（💯 太惊艳了！）
 *   2. 三项都 <40 → keep-it-up（💪 继续加油！）
 *   3. 三项都 <60 → not-bad（👏 还不错！）
 *   4. 其余取最高的一维 → impressive-accent / very-accurate / very-fluent
 * 同分按「标准 → 精确 → 流利」固定顺序取第一个（稳定，不随机）。
 *
 * ⚠️ 这里只决定**面板文案**，不再决定声音：出分音效按**总分**十档取
 *    （`lib/score-sound.ts`，用户 2026-12-23 定）。两套判据互不绑定。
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

const FEEDBACK_COPY: Record<VoiceFeedbackKey, VoiceFeedbackCopy> = {
  excellence: { emoji: '💯', text: COPY.messages.lib.voiceFeedback.feedbackCopyText },
  'impressive-accent': { emoji: '👍', text: COPY.messages.lib.voiceFeedback.feedbackCopyText2 },
  'very-fluent': { emoji: '👍', text: COPY.messages.lib.voiceFeedback.feedbackCopyText3 },
  'very-accurate': { emoji: '👍', text: COPY.messages.lib.voiceFeedback.feedbackCopyText4 },
  'not-bad': { emoji: '👏', text: COPY.messages.lib.voiceFeedback.feedbackCopyText5 },
  'keep-it-up': { emoji: '💪', text: COPY.messages.lib.voiceFeedback.feedbackCopyText6 },
}

const HIGHEST_KEY: Record<VoiceFeedbackDimension, VoiceFeedbackKey> = {
  standard: 'impressive-accent',
  accuracy: 'very-accurate',
  fluency: 'very-fluent',
}

/** 三维分 → 顶部点评（没有可判定的分数时返回 null） */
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
  return { key, ...FEEDBACK_COPY[key] }
}
