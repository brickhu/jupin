import type { ScoreParts } from '@jushuo/shared'

/**
 * ⭐ 出分确认页的固定人声反馈 —— key 到音频文件的唯一映射（9 条 = 3 结果 × 3 维度）。
 *
 * 规则（2026-12-16 定）：
 *   · 首次挑战 / 刷新最佳：夸**最高**的维度；
 *   · 保留最佳：点出**最低**的维度，作为下次练习方向；
 *   · 平分按「地道 → 精准 → 流利」固定顺序取第一个（稳定，不随机）；
 *   · 没有可用的三维分（老数据 / parts 缺失）⇒ null，**不硬凑一句**。
 *
 * ⚠️ 只读 `parts` 的原始分（不是展示字符串）；`previousBest` 只有总分，
 *    没有上一次三维，所以这里不做“哪个维度提升了”的判断。
 */
export const VOICE_FEEDBACK_DIMENSIONS = ['standard', 'accuracy', 'fluency'] as const

export type VoiceFeedbackDimension = (typeof VOICE_FEEDBACK_DIMENSIONS)[number]
export type VoiceFeedbackOutcome = 'first' | 'newhigh' | 'keep'
export type VoiceFeedbackKey = `${VoiceFeedbackOutcome}-${VoiceFeedbackDimension}`

export interface VoiceFeedbackInput {
  firstEver: boolean
  isUpdate: boolean
  parts?: Partial<Pick<ScoreParts, VoiceFeedbackDimension>> | null
}

export function voiceFeedbackKeyOf(input: VoiceFeedbackInput): VoiceFeedbackKey | null {
  const outcome: VoiceFeedbackOutcome = input.firstEver ? 'first' : input.isUpdate ? 'newhigh' : 'keep'
  const wantLowest = outcome === 'keep'
  let picked: { dimension: VoiceFeedbackDimension; value: number } | null = null
  for (const dimension of VOICE_FEEDBACK_DIMENSIONS) {
    const value = input.parts?.[dimension]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    if (!picked || (wantLowest ? value < picked.value : value > picked.value)) {
      picked = { dimension, value }
    }
  }
  if (!picked) return null
  return (outcome + '-' + picked.dimension) as VoiceFeedbackKey
}

const VALID_KEYS = new Set<string>(
  (['first', 'newhigh', 'keep'] as const).flatMap((outcome) =>
    VOICE_FEEDBACK_DIMENSIONS.map((dimension) => outcome + '-' + dimension),
  ),
)

/** key → 包内音频地址；未知 key 返回空串（不把任意输入拼成路径） */
export function voiceFeedbackSrcOf(key?: string | null): string {
  if (!key || !VALID_KEYS.has(key)) return ''
  return '/assets/voice-feedback/' + key + '.mp3'
}
