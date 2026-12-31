/**
 * ⭐ 公开句页的搜索 / 目录口径（纯函数） —— 微信搜一搜的页面层只认这几件事：
 *
 *   · 页面 URL 能直接打开，不依赖用户身份 / 上下文（官方搜索优化指南）；
 *   · 页面标题与正文用同一份内容，标题同时交给 `wx.setNavigationBarTitle` 与分享回调；
 *   · 句库目录用真实的 `<navigator>` 链接到每一句和下一页，爬虫才能顺着链接发现全库；
 *   · 不在隐藏节点里塞关键词 ——「英文跟读 / 影子跟读 / 英文口语」只出现在用户可见的标题、
 *     导语和练习提示里。
 *
 * ⚠️ 标题的拼接只在这里做：页面、分享、目录页不能各写一份，否则搜索结果与用户打开的
 *    页面就可能不是同一个标题。`sitemap.json` 已下线，不再作为公开页的收录开关。
 */
import type { ArticleCard } from '@jushuo/shared'
import { COPY } from '../../copy/zh-CN'
import { ROUTES } from '../../lib/app-routes'

/** 公开句库目录每页几条（服务端上限 100；取 50 让目录 URL 少翻几页） */
export const SENTENCE_LIBRARY_PAGE_SIZE = 50

/** 公开目录的页码：非法值回第 1 页；上限只防超大 offset 请求，不参与业务含义 */
export function sentenceLibraryPageOf(raw: string | undefined): number {
  const parsed = Number.parseInt(String(raw ?? '').trim(), 10)
  if (!Number.isFinite(parsed) || parsed < 1) return 1
  return Math.min(parsed, 9999)
}

export function sentenceLibraryOffset(page: number): number {
  return (sentenceLibraryPageOf(String(page)) - 1) * SENTENCE_LIBRARY_PAGE_SIZE
}

/**
 * ⭐ 公开句页标题：`英文跟读｜原句｜译文`。
 * 空的部分不拼；原句和译文都没有时才用兜底标题（绝不补假句子）。
 */
export function sentenceDocumentTitle(text: string, translation: string): string {
  const copy = COPY.messages.pages.sentenceIndex
  const parts = [copy.documentTitlePrefix]
  const en = String(text ?? '').trim()
  const zh = String(translation ?? '').trim()
  if (en) parts.push(en)
  if (zh) parts.push(zh)
  if (parts.length === 1) return copy.documentTitleFallback
  return parts.join(copy.documentTitleSeparator)
}

/** 公开句库目录的标题；第 2 页起带页码，避免所有分页共用一个标题 */
export function sentenceLibraryTitle(page: number): string {
  const copy = COPY.messages.pages.sentenceIndex
  const safePage = sentenceLibraryPageOf(String(page))
  const base = copy.libraryTitle
  if (safePage === 1) return base
  return (
    base +
    copy.documentTitleSeparator +
    copy.libraryPagePrefix +
    safePage +
    copy.libraryPageSuffix
  )
}

/** 公开句页地址（目录里每条与分享路径共用） */
export function sentenceDetailUrl(articleId: string): string {
  return ROUTES.sentence.url + '?articleId=' + encodeURIComponent(String(articleId ?? '').trim())
}

/** 公开句库目录地址；第 1 页保持为不带 query 的入口 */
export function sentenceLibraryPageUrl(page: number): string {
  const safePage = sentenceLibraryPageOf(String(page))
  return safePage === 1 ? ROUTES.sentence.url : ROUTES.sentence.url + '?page=' + safePage
}

/** 目录里的一条：只展示公开内容，链接是 `<navigator>` 的真路径（不是点击回调） */
export interface SentenceDirectoryRow {
  articleId: string
  text: string
  translation: string
  url: string
}

export function sentenceDirectoryRowsOf(items: ArticleCard[]): SentenceDirectoryRow[] {
  return items
    .map((item) => ({
      articleId: String(item.articleId ?? '').trim(),
      text: String(item.text ?? '').trim(),
      translation: String(item.translation ?? '').trim(),
      url: sentenceDetailUrl(item.articleId),
    }))
    .filter((row) => row.articleId !== '' && row.text !== '')
}

/** 这一页后面还有没有下一句；服务端 total 是分页前总数，不能用 items.length === limit 猜 */
export function sentenceLibraryHasNext(total: number, offset: number, count: number): boolean {
  return Number.isFinite(total) && total > offset + count
}
