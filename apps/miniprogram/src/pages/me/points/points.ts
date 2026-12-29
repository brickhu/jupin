import { fetchPoints } from '../../../lib/api/client'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { compactNumber } from '../../../lib/number-format'
import { toPointLedgerRow, type PointLedgerRow } from '../lib/points-view'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「积分」详情页（prd §7.6a；用户 2026-12-25 定）：
 *   · 入口在用户面板统计卡第一格（标题「积分」+ 数量 + ⭐）；
 *   · 顶部：积分总数 + 口径说明（只增不减、不可花）；
 *   · 下面：积分流水（倒序，游标分页 = 上一条 id；复用共享 ledger-item）。
 *
 * ⚠️ 这一页不自己算余额 / 不自己拼积分：全部来自 `GET /api/user/points`（服务端账本）。
 * ⚠️ 拉取失败保留已画出来的内容，只显示错误条 + 重试；`onShow` 回来重新拉最新。
 */
Page({
  data: {
    copy: COPY.pages.mePoints,
    navTop: 0,
    loading: true,
    error: '',
    /** 当前积分总数 */
    points: 0,
    pointsText: '0',
    rows: [] as PointLedgerRow[],
    /** 还有没有更早的流水 */
    hasMore: false,
    loadingMore: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** 每次回到这一页都重新取（刚从朗读 / 生词复习回来时总数与流水都变了） */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  /** 总数 + 第一页流水 */
  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const res = await fetchPoints()
      this.setData({
        loading: false,
        points: res.points,
        pointsText: compactNumber(res.points),
        rows: res.items.map((item) => toPointLedgerRow(item)),
        hasMore: res.nextBefore !== null,
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  /** 翻更早的流水（游标：拿最后一条的 id 当 before） */
  async onMore() {
    if (this.data.loadingMore || !this.data.hasMore) return
    const last = this.data.rows[this.data.rows.length - 1]
    if (!last) return
    this.setData({ loadingMore: true })
    try {
      const res = await fetchPoints(last.id)
      this.setData({
        points: res.points,
        pointsText: compactNumber(res.points),
        rows: this.data.rows.concat(res.items.map((item) => toPointLedgerRow(item))),
        hasMore: res.nextBefore !== null,
        loadingMore: false,
      })
    } catch (err) {
      this.setData({ loadingMore: false })
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    }
  },

  onRetry() {
    void this.load()
  },
})
