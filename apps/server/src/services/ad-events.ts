import { count, desc, gte } from 'drizzle-orm'

import {
  adErrorCategory,
  AD_FAULT_CATEGORIES,
  type AdErrorCategory,
  type AdErrorStage,
} from '@jushuo/shared'

import { db } from '../db'
import { adErrorEvents } from '../db/schema'

/**
 * ⭐ **激励视频失败事件**（prd §7.7）—— 端侧上报，服务端按错误码分类落库。
 *
 * 目的：把「无合适广告 / 频控」（正常波动）与「广告位审核 / 驳回 / 封禁 / 关闭、
 * 参数或单元无效、服务异常」（故障）分开看，而不是所有失败都糊成一个「加载失败」。
 * 分类口径在 shared `adErrorCategory`，端侧与服务端同源。
 */

const ERR_MSG_MAX = 255

export interface RecordAdEventInput {
  stage: AdErrorStage
  errCode?: number | null
  errMsg?: string | null
}

export async function recordAdError(userId: number, input: RecordAdEventInput): Promise<boolean> {
  const errCode =
    typeof input.errCode === 'number' && Number.isFinite(input.errCode) && input.errCode > 0
      ? Math.trunc(input.errCode)
      : null
  const errMsg =
    typeof input.errMsg === 'string' && input.errMsg.trim()
      ? input.errMsg.trim().slice(0, ERR_MSG_MAX)
      : null
  await db.insert(adErrorEvents).values({
    userId,
    stage: input.stage,
    errCode,
    errMsg,
    category: adErrorCategory(errCode ?? undefined),
  })
  return true
}

export interface AdErrorSummary {
  /** 统计窗口（小时） */
  hours: number
  total: number
  /** 按分类聚合；正常波动（no-fill）与故障分开 */
  byCategory: { category: AdErrorCategory; count: number; fault: boolean }[]
  /** 按错误码聚合（最近的错误码分布；没有 errCode 的为 null） */
  byCode: { errCode: number | null; count: number }[]
}

/**
 * 最近 N 小时的失败分布，给运维 / 管理台看「是不是广告位出了故障」。
 *
 * ⚠️ 无合适广告（1004）是正常波动，`fault=false`；platform / config / service / unknown 是故障。
 */
export async function summarizeAdErrors(hours: number = 24): Promise<AdErrorSummary> {
  const h = Number.isFinite(hours) && hours > 0 ? Math.min(Math.trunc(hours), 24 * 30) : 24
  const since = new Date(Date.now() - h * 3600_000)

  const catRows = await db
    .select({ category: adErrorEvents.category, n: count() })
    .from(adErrorEvents)
    .where(gte(adErrorEvents.createdAt, since))
    .groupBy(adErrorEvents.category)
    .orderBy(desc(count()))
  const codeRows = await db
    .select({ errCode: adErrorEvents.errCode, n: count() })
    .from(adErrorEvents)
    .where(gte(adErrorEvents.createdAt, since))
    .groupBy(adErrorEvents.errCode)
    .orderBy(desc(count()))
    .limit(30)

  const byCategory = catRows.map((r) => {
    const category = r.category as AdErrorCategory
    return { category, count: Number(r.n), fault: AD_FAULT_CATEGORIES.includes(category) }
  })
  const total = byCategory.reduce((s, r) => s + r.count, 0)
  return {
    hours: h,
    total,
    byCategory,
    byCode: codeRows.map((r) => ({ errCode: r.errCode ?? null, count: Number(r.n) })),
  }
}
