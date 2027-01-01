import { and, asc, eq, inArray } from 'drizzle-orm'
import {
  WX_SEARCH_BATCH_SIZE,
  WX_SEARCH_DATASETS,
  wxSearchBatches,
  wxSearchPageOf,
  wxSearchPagesOf,
  type WxSearchArticleInput,
  type WxSearchMode,
  type WxSearchPage,
  type WxSearchUpdate,
} from '@jushuo/shared'

import { db } from '../db'
import { articles } from '../db/schema'
import { env } from '../env'
import { callWxApi, type WxError } from './wx-access-token'

/**
 * ⭐ 微信搜一搜「内容接入」数据推送（PRD §7.11c）。
 *
 * 官方接口 `search.submitPages`：
 *   POST https://api.weixin.qq.com/wxa/search/wxaapi_submitpages?access_token=...
 *   body = { pages: [{ path, query, data_list }] }
 *
 * ⚠️ 内容接入的资格 / 测试数据审核 / 正式数据审核都在微信后台，代码不能绕过；
 *    没获资格时微信返回 108003，这里翻成可照做的提示（工具与日志都看得懂）。
 * ⚠️ 只推**已上线**（is_active=true）且有正文的句子；草稿不推。
 *    删除信号（update=3）只在管理端下架 / 删除时显式发送。
 * ⚠️ 推送是管理端写入的**附带动作**：失败只记日志，不能让内容保存失败。
 */

export const WX_SEARCH_SUBMIT_URL =
  'https://api.weixin.qq.com/wxa/search/wxaapi_submitpages'

export interface WxSearchArticleRow extends WxSearchArticleInput {
  isActive: boolean
}

interface WxSearchSubmitResponse extends WxError {
  /**
   * ⚠️⚠️ 实测（2027-01-01）：AppID 没有推送权限时，微信仍可能返回
   * `errcode: 0, errmsg: "ok"`，**同时**带 `scope_data_errmsg: "该 appid 暂不允许推送数据"`。
   * 不能只看 errcode，否则会把被拒当成功。
   */
  scope_data_errmsg?: string
}

const ARTICLE_COLUMNS = {
  id: articles.id,
  text: articles.text,
  translation: articles.translation,
  author: articles.author,
  publishedAt: articles.publishedAt,
  createdAt: articles.createdAt,
  isActive: articles.isActive,
} as const

export interface WxSearchSyncSummary {
  mode: WxSearchMode
  dataset: (typeof WX_SEARCH_DATASETS)[WxSearchMode]
  total: number
  applied: boolean
  pushed: number
  batches: number
  batchSize: number
}

/** 当前环境配置的自动推送模式；off（默认）不自动推 */
export function wxSearchAutoMode(): WxSearchMode | null {
  const mode = env.WX_SEARCH_PUSH_MODE
  return mode === 'test' || mode === 'live' ? mode : null
}

/** 按 id 读一条文章（含搜索需要的字段） */
export async function wxSearchArticleOf(id: string): Promise<WxSearchArticleRow | null> {
  const [row] = await db
    .select(ARTICLE_COLUMNS)
    .from(articles)
    .where(eq(articles.id, id))
    .limit(1)
  return row ?? null
}

/** 把一篇公开句页的推送载荷发出去；update=3 表示删除 */
export async function pushWxSearchArticle(
  article: WxSearchArticleInput,
  mode: WxSearchMode,
  update: WxSearchUpdate = 1,
): Promise<void> {
  const page = wxSearchPageOf(article, { mode, update })
  await submitWxSearchPages([page], mode)
}

/** 把一批页面按微信限额分批推送（每批最多 100 页） */
export async function submitWxSearchPages(
  pages: WxSearchPage[],
  mode: WxSearchMode,
): Promise<{ pushed: number; batches: number }> {
  if (pages.length === 0) return { pushed: 0, batches: 0 }
  let pushed = 0
  let batches = 0
  for (const batch of wxSearchBatches(pages, WX_SEARCH_BATCH_SIZE)) {
    try {
      const res = await callWxApi<WxSearchSubmitResponse>(WX_SEARCH_SUBMIT_URL, { pages: batch })
      const scopeError = String(res.scope_data_errmsg ?? '').trim()
      if (scopeError) throw new Error(scopeError)
    } catch (err) {
      throw new Error(explainWxSearchError(err))
    }
    pushed += batch.length
    batches += 1
  }
  return { pushed, batches }
}

/** 把微信的错误码翻成运营能照做的提示；保留原始 errcode / errmsg 便于排查 */
export function explainWxSearchError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  if (raw.includes('暂不允许推送数据')) {
    return `当前 AppID 暂未获得内容接入推送权限（未申请或审核未通过）：请到小程序后台「推广与搜索 → 微信搜一搜 → 运营中心 → 内容接入」先提交申请 / 等待审核（${raw}）。`
  }
  const hints: [string, string][] = [
    [
      '108003',
      '微信内容接入未获权限：请先在小程序后台「推广与搜索 → 微信搜一搜 → 运营中心 → 内容接入」提交申请并通过审核（测试数据需先申请；正式数据需审核通过）。',
    ],
    ['85091', '小程序后台的搜索开关被关闭，请到设置页打开。'],
    ['85083', '小程序搜索功能被禁用。'],
    ['40066', '页面被 sitemap 规则禁止索引；请检查小程序后台的页面索引设置。'],
    ['47006', '今日推送页面数达到微信限额（50 万），请明天再试。'],
    ['47004', '单次推送页面超过微信上限（1000），请拆分后再试。'],
    ['45002', '请求体过大，请减少本批页面数后重试。'],
    ['40211', '数据结构校验失败，请检查 data_list 字段类型与必填项。'],
  ]
  const hit = hints.find(([code]) => raw.includes(code))
  return hit ? `${hit[1]}（${raw}）` : raw
}

/**
 * 批量同步**已上线**句子的公开句页到微信搜一搜。
 *
 * ⚠️ `apply=false` 只读库并报告条数，不调微信、不消耗配额。
 * ⚠️ 这是供审核前演练 / 审核后全量推送的显式管理动作；与自动增量推送（WX_SEARCH_PUSH_MODE）互不影响。
 */
export async function syncWxSearchArticles(opts: {
  mode: WxSearchMode
  ids?: string[]
  limit?: number
  apply: boolean
  nowSec?: number
}): Promise<WxSearchSyncSummary> {
  const base = {
    mode: opts.mode,
    dataset: WX_SEARCH_DATASETS[opts.mode],
    total: 0,
    applied: opts.apply,
    pushed: 0,
    batches: 0,
    batchSize: WX_SEARCH_BATCH_SIZE,
  }
  if (opts.ids !== undefined && opts.ids.length === 0) return base

  const where =
    opts.ids !== undefined
      ? and(eq(articles.isActive, true), inArray(articles.id, opts.ids))
      : eq(articles.isActive, true)
  const query = db
    .select(ARTICLE_COLUMNS)
    .from(articles)
    .where(where)
    .orderBy(asc(articles.id))
  const rows = opts.limit !== undefined ? await query.limit(opts.limit) : await query
  const pages = wxSearchPagesOf(rows, {
    mode: opts.mode,
    nowSec: opts.nowSec ?? Math.floor(Date.now() / 1000),
  })
  const total = pages.length
  if (!opts.apply) return { ...base, total }

  const { pushed, batches } = await submitWxSearchPages(pages, opts.mode)
  return { ...base, total, pushed, batches }
}
