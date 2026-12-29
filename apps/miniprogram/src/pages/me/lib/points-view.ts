import { normalizeLevel, type PointLedgerItem } from '@jushuo/shared'

import { agoText } from '../../../lib/time'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 积分流水的展示映射（prd §7.6a）—— 页面只负责取数 / 分页，
 *    reason → 文案的映射、时间取哪个字段都在这里（文案表在 `copy/zh-CN.ts`；纯函数，可单测）。
 */

export interface PointLedgerRow {
  id: number
  label: string
  /** 恒为正：积分只增不减（像饼干流水一样带 + 号） */
  deltaText: string
  timeText: string
  /** 入账（绿）—— 积分只有入账，没有出账 */
  income: boolean
}

/** 认不出的 reason 一律叫「积分奖励」—— 加一种 reason 不该逼端侧发版 */
export const POINT_REASON_TEXT: Record<string, string> = {
  read_confirm: COPY.messages.pages.meLibPointsView.pointReasonTextReadConfirm,
  vocab_review: COPY.messages.pages.meLibPointsView.pointReasonTextVocabReview,
}

/** reason + 难度 → 流水行名目：「朗读挑战 · A2」/「背单词复习」/「积分奖励」 */
export function pointLedgerLabelOf(
  item: Pick<PointLedgerItem, 'reason' | 'difficulty'>,
): string {
  if (item.reason === 'read_confirm') {
    const lv = normalizeLevel(item.difficulty ?? null)
    return POINT_REASON_TEXT.read_confirm + (lv === null ? '' : ' · ' + lv)
  }
  return POINT_REASON_TEXT[item.reason] ?? COPY.messages.pages.meLibPointsView.pointLedgerLabelOf
}

/**
 * 一条积分流水 → 展示行。
 *
 * ⚠️ 时间用 `achievedAt`（成就发生的那一刻），不是 `createdAt`（入账时刻）：
 *    兜底清扫补跑结算时两者会差很远；没有 achievedAt（背单词）才退回 createdAt。
 */
export function toPointLedgerRow(item: PointLedgerItem, now?: number): PointLedgerRow {
  const at = item.achievedAt ?? item.createdAt
  return {
    id: item.id,
    label: pointLedgerLabelOf(item),
    deltaText: '+' + Math.abs(Math.trunc(item.delta)),
    timeText: agoText(at, now),
    income: true,
  }
}
