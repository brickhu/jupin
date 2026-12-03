import { isNotNull } from 'drizzle-orm'
import { participations } from '../db/schema'

/**
 * ⭐⭐ **「已确认的参与」判据** —— 所有榜单 / 人数 / 我的最好分 / 参与列表都必须带上它。
 *
 * 用户 2026-12-03 定：participation 在**第一次提交**时建行（三态共用一行），
 * status='pending' 时 `bestSubmissionId` 为 null；确认后由 `syncParticipation` 写入。
 * ⇒ 判据用 `bestSubmissionId IS NOT NULL`：
 *    · 与 status 同义（status 只用于表达"待确认"这一态）；
 *    · 且天然排除了"尚未确认"的行 —— 它们不该出现在任何竞技口径里。
 *
 * ⚠️ 漏加这个判据的症状：句子的参与人数 +1、我的战绩显示 0 分、榜单多出空行。
 */
export const confirmedParticipation = isNotNull(participations.bestSubmissionId)
