import { fetchNotifications, markNotificationsRead } from '../../../lib/api/client'
import { attachAvatarSrc } from '../../../lib/avatar'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { notificationRowOf, type NotificationRowView } from '../lib/notifications-view'
import { backToHome, go } from '../../../lib/route'
import { markReturnRefresh } from '../../../lib/return-refresh'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ **通知中心**（prd §7.13，2026-12-27 定）—— 首页浏览态底部「N 条未读」入口进来。
 *
 * · 倒序列表（最新在上）+ 未读数；游标 = 上一页最后一条 id（`nextCursor`）；
 * · 各类通知的文案与点击去向全在 `pages/me/lib/notifications-view`（纯函数，可单测）；
 * · 点一条：先乐观标已读（失败不挡跳转），再跳对应页面 ——
 *   like → 本句排行榜、read → 首页并锁定到本句、follow → 对方主页；
 * · 有未读时页头显示未读数与「全部已读」；未读数回到 0 后整块页头不显示。
 *
 * ⚠️ 取数失败只留错误条 + 重试，不清空已经画出来的列表（与积分流水同一套）。
 * ⚠️ `onShow` 每次回来重新拉第一页（刚点过通知 / 未读数可能已变）。
 */
Page({
  data: {
    copy: COPY.pages.meNotifications,
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as NotificationRowView[],
    unreadCount: 0,
    /** 下一 页的游标；null = 到底了 */
    nextCursor: null as number | null,
    loadingMore: false,
    readingAll: false,
  },

  /** 每次 load 的编号：回包时对不上就丢弃（重复拉 / 切页的旧回包） */
  generation: 0,

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    if (!this.data.loading) void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    void this.loadMore()
  },

  /** 第一页（同时刷新未读数） */
  async load() {
    const generation = ++this.generation
    this.setData({ error: '', loadingMore: false, loading: this.data.rows.length === 0 })
    try {
      const res = await fetchNotifications()
      if (generation !== this.generation) return
      const rows = await attachAvatarSrc(res.items.map(notificationRowOf))
      if (generation !== this.generation) return
      this.setData({
        loading: false,
        rows,
        unreadCount: res.unreadCount,
        nextCursor: res.nextCursor,
      })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.meNotifications.load })
    }
  },

  /** 更早的一页（游标分页；滚到底自动续，也有显式按钮兜底） */
  async loadMore() {
    if (this.data.loading || this.data.loadingMore || this.data.nextCursor === null) return
    const cursor = this.data.nextCursor
    const generation = this.generation
    this.setData({ loadingMore: true })
    try {
      const res = await fetchNotifications(cursor)
      if (generation !== this.generation) return
      const more = await attachAvatarSrc(res.items.map(notificationRowOf))
      if (generation !== this.generation) return
      this.setData({
        rows: this.data.rows.concat(more),
        unreadCount: res.unreadCount,
        nextCursor: res.nextCursor,
        loadingMore: false,
      })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({ loadingMore: false })
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    }
  },

  onMore() {
    void this.loadMore()
  },

  onRetry() {
    void this.load()
  },

  /** 点一条：未读就先标已读（乐观 + 以服务端返回的未读数为准），再按 kind 跳走 */
  async onTapRow(e: WechatMiniprogram.BaseEvent) {
    const index = Number(e.currentTarget.dataset.index)
    const row = this.data.rows[index]
    if (!row) return

    if (!row.read) {
      /** 标已读会改变首页未读数：给返回刷新留脏标记，首页 onShow 才按需重拉 */
      markReturnRefresh('notifications')
      const rows = this.data.rows.slice()
      rows[index] = { ...row, read: true }
      this.setData({ rows, unreadCount: Math.max(0, this.data.unreadCount - 1) })
      try {
        const res = await markNotificationsRead({ ids: [row.id] })
        /** 并发点几条时旧回包可能带回更大的旧数 —— 只允许把未读数往下收 */
        this.setData({ unreadCount: Math.min(this.data.unreadCount, res.unreadCount) })
      } catch {
        /** 标已读失败不挡跳转；下次进页会重新拉权威未读数 */
      }
    }
    if (row.homeArticleId) {
      /** ⭐ 回首页锁定这一句：reLaunch 重建首页，避免在通知页上再压一层首页 */
      backToHome(row.homeArticleId)
      return
    }
    void go(row.url)
  },

  /** 全部标已读（幂等；用服务端返回的权威未读数覆盖本地） */
  async onReadAll() {
    if (this.data.readingAll || this.data.unreadCount === 0) return
    this.setData({ readingAll: true })
    try {
      const res = await markNotificationsRead({ all: true })
      markReturnRefresh('notifications')
      this.setData({
        unreadCount: res.unreadCount,
        readingAll: false,
        rows: this.data.rows.map((r) => (r.read ? r : { ...r, read: true })),
      })
    } catch (err) {
      this.setData({ readingAll: false })
      wx.showToast({ title: (err as Error).message || COPY.messages.common.operationFailed, icon: 'none' })
    }
  },
})
