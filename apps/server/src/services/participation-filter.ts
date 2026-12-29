import { isNotNull } from 'drizzle-orm'
import { participations } from '../db/schema'

/**
 * ⭐⭐ **「已确认的参与」判据** —— 所有榜单 / 人数 / 我的最好分 / 参与列表都必须带上它。
 *
 * 用户 2026-12-03 定：participation 在**第一次提交**时建行（三态共用一行）：
 * 有待确认提交时 `pendingSubmissionId` 非空；确认后 `syncParticipation` 写入
 * `bestSubmissionId`。⇒ 判据用 `bestSubmissionId IS NOT NULL`，天然排除尚未确认的行。
 *
 * ⚠️ 漏加这个判据的症状：句子的参与人数 +1、我的战绩显示 0 分、榜单多出空行。
 */
export const confirmedParticipation = isNotNull(participations.bestSubmissionId)
