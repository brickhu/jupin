/**
 * 微信搜一搜「内容接入」的页面推送载荷（search.submitPages）。
 *
 * 官方接口：POST https://api.weixin.qq.com/wxa/search/wxaapi_submitpages
 * 文档：https://developers.weixin.qq.com/miniprogram/dev/server/API/wxsearch/api_submitpages
 *
 * ⚠️ path + query 是微信侧唯一的页面 id；我们的公开句页是
 *    `pages/sentence/index?articleId=<id>`。payload 里的标题 / 正文必须和用户实际打开的
 *    公开页一致（微信会校验页面可达性和内容一致性），所以标题与小程序端
 *    `sentenceDocumentTitle` 保持同一格式。
 * ⚠️ 这里只做纯数据构造，不调接口、不读环境；调用方负责资格 / 审核状态与 access_token。
 */

export type WxSearchMode = 'test' | 'live'
export type WxSearchDataset = 'wxsearch_testcpdata' | 'wxsearch_cpdata'
export type WxSearchUpdate = 1 | 3

export const WX_SEARCH_DATASETS: Record<WxSearchMode, WxSearchDataset> = {
  test: 'wxsearch_testcpdata',
  live: 'wxsearch_cpdata',
}

export const WX_SEARCH_ARTICLE_PATH = 'pages/sentence/index'
export const WX_SEARCH_TITLE_PREFIX = '英文跟读'
export const WX_SEARCH_TITLE_SEPARATOR = '｜'
export const WX_SEARCH_TITLE_FALLBACK = '英文跟读｜金句'

export interface WxSearchArticleInput {
  id: string
  text?: string | null
  translation?: string | null
  author?: string | null
  publishedAt?: Date | string | null
  createdAt?: Date | string | null
}

export interface WxSearchData {
  '@type': WxSearchDataset
  /** 1 = 新增 / 覆盖更新；3 = 删除 */
  update: WxSearchUpdate
  content_id: string
  /** 固定为 2（官方约定） */
  page_type: 2
  title: string
  abstract: string[]
  /** 纯文本，不能带 HTML 标签 */
  mainbody: string
  /** unix 秒 */
  time_publish: number
  /** unix 秒 */
  time_modify: number
}

export interface WxSearchPage {
  path: string
  query: string
  data_list: WxSearchData[]
}

/** 与小程序 `sentenceDocumentTitle()` 同一格式：英文跟读｜原句｜译文 */
export function wxSearchTitleOf(text: string | null | undefined, translation: string | null | undefined): string {
  const en = String(text ?? '').trim()
  const zh = String(translation ?? '').trim()
  const parts = [WX_SEARCH_TITLE_PREFIX]
  if (en) parts.push(en)
  if (zh) parts.push(zh)
  if (parts.length === 1) return WX_SEARCH_TITLE_FALLBACK
  return parts.join(WX_SEARCH_TITLE_SEPARATOR)
}

function unixSecondsOf(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value))
  if (!Number.isFinite(ms)) return null
  return Math.floor(ms / 1000)
}

export function wxSearchPageOf(
  article: WxSearchArticleInput,
  opts: { mode: WxSearchMode; update?: WxSearchUpdate; nowSec?: number },
): WxSearchPage {
  const id = String(article.id ?? '').trim()
  const text = String(article.text ?? '').trim()
  const translation = String(article.translation ?? '').trim()
  const nowSec = Math.floor(opts.nowSec ?? Date.now() / 1000)
  const published = unixSecondsOf(article.publishedAt) ?? unixSecondsOf(article.createdAt) ?? nowSec
  const body = [text, translation].filter(Boolean).join('\n\n')

  return {
    path: WX_SEARCH_ARTICLE_PATH,
    query: 'articleId=' + encodeURIComponent(id),
    data_list: [
      {
        '@type': WX_SEARCH_DATASETS[opts.mode],
        update: opts.update ?? 1,
        content_id: id,
        page_type: 2,
        title: wxSearchTitleOf(text, translation),
        abstract: [text, translation].filter(Boolean),
        mainbody: body,
        time_publish: published,
        time_modify: Math.max(nowSec, published),
      },
    ],
  }
}

/** 批量构造；缺 id 或正文的脏数据跳过（不把空页面推给微信） */
export function wxSearchPagesOf(
  articles: WxSearchArticleInput[],
  opts: { mode: WxSearchMode; update?: WxSearchUpdate; nowSec?: number },
): WxSearchPage[] {
  return articles
    .filter((a) => String(a.id ?? '').trim() !== '' && String(a.text ?? '').trim() !== '')
    .map((a) => wxSearchPageOf(a, opts))
}

/** 每批最多 100 个页面（微信单次上限 1000；我们在包体大小与排错粒度上取更保守的值） */
export const WX_SEARCH_BATCH_SIZE = 100

export function wxSearchBatches<T>(items: T[], size = WX_SEARCH_BATCH_SIZE): T[][] {
  const out: T[][] = []
  const n = Math.max(1, Math.floor(size))
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n))
  return out
}
