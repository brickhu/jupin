import type { ArticleParticipationRow } from '@jushuo/shared'

import { fetchArticleParticipations } from '../../lib/api/client'
import { attachAvatarSrc } from '../../lib/avatar'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { newestRowOf, type NewestRowView } from '../../lib/leaderboard-view'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **最新参与**（2026-12-18；设计稿 1551:5530）—— **本句**的参与者动态列表。
 *
 * 取数：`GET /api/article/{id}/participations?sort=time`
 * → 服务端按 `participations.lastAt` 倒序 = 最近一次已出分 submission 的 `createdAt`。
 * 一人一行（参与记录），**不是** submission 流水：同一人读了 100 次仍是一行，
 * 所以「发起第 N 次挑战」的 N = `attempts`，最佳战绩 = `bestScore`。
 *
 * ⚠️ 分页与排行榜同一套：一次 20，滚到底自动续（也有显式「加载更多」兜底）。
 * ⚠️ 只取已确认的参与（接口的 confirmedParticipation 已过滤）。
 */
const PAGE_SIZE = 20

type RowWithAvatar = ArticleParticipationRow & { avatarSrc: string }

Page({
  data: {
    copy: COPY.pages.leaderboardNewest,
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as NewestRowView[],
    total: 0,
    loadingMore: false,
  },

  articleId: '',
  generation: 0,

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    this.articleId = String(query.articleId ?? '')
    void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 滚到底自动续页（加载中 / 已到底时 loadMore 自己会直接返回） */
  onReachBottom() {
    void this.loadMore()
  },

  onRetry() {
    void this.load()
  },

  onMore() {
    void this.loadMore()
  },

  async load() {
    const articleId = this.articleId
    if (!articleId) {
      this.setData({ loading: false, error: COPY.messages.common.noArticleSpecified })
      return
    }
    const generation = ++this.generation
    this.setData({ loading: true, error: '' })
    try {
      const page = await fetchArticleParticipations(articleId, {
        sort: 'time',
        limit: PAGE_SIZE,
        offset: 0,
      })
      const rowsWithAvatars: RowWithAvatar[] = await attachAvatarSrc(page.items)
      if (generation !== this.generation) return
      this.setData({
        loading: false,
        rows: rowsWithAvatars.map(newestRowOf),
        total: page.total,
      })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.leaderboardNewest.load })
    }
  },

  async loadMore() {
    if (this.data.loading || this.data.loadingMore) return
    const articleId = this.articleId
    const offset = this.data.rows.length
    if (!articleId || offset >= this.data.total) return
    const generation = this.generation
    this.setData({ loadingMore: true })
    try {
      const page = await fetchArticleParticipations(articleId, {
        sort: 'time',
        limit: PAGE_SIZE,
        offset,
      })
      const rowsWithAvatars: RowWithAvatar[] = await attachAvatarSrc(page.items)
      if (generation !== this.generation) return
      this.setData({
        rows: this.data.rows.concat(rowsWithAvatars.map(newestRowOf)),
        total: page.total,
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    } finally {
      if (generation === this.generation) this.setData({ loadingMore: false })
    }
  },
})
