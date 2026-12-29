import {
  COOKIE_PACKS,
  GOODS_KIND,
  INFINITE_ENERGY_PACKS,
  type UserOrderItem,
} from '@jushuo/shared'

import { fetchOrders } from '../../../lib/api/client'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { agoText } from '../../../lib/time'
import { HOME_URL, ROUTES, goPublic } from '../../../lib/route'
import * as me from '../../../lib/store'
import { COPY } from '../../../copy/zh-CN'

const ORDER_TITLES = new Map(
  [...INFINITE_ENERGY_PACKS, ...COOKIE_PACKS].map((g) => [g.code, g.title]),
)

interface OrderRow {
  outTradeNo: string
  title: string
  statusText: string
  statusTone: string
  amountText: string
  timeText: string
}

function statusOf(status: string): { text: string; tone: string } {
  switch (status) {
    case 'paid':
      return { text: COPY.pages.meOrders.statusPaid, tone: 'text-success' }
    case 'pending':
      return { text: COPY.pages.meOrders.statusPending, tone: 'text-warning' }
    case 'refunded':
      return { text: COPY.pages.meOrders.statusRefunded, tone: 'text-page-on opacity-50' }
    case 'failed':
      return { text: COPY.pages.meOrders.statusFailed, tone: 'text-error' }
    default:
      return { text: COPY.pages.meOrders.statusClosed, tone: 'text-page-on opacity-50' }
  }
}

function orderRowOf(item: UserOrderItem): OrderRow {
  const title =
    ORDER_TITLES.get(item.goodsCode) ||
    (item.kind === GOODS_KIND.cookies
      ? COPY.pages.meOrders.cookiesTitle
      : item.kind === GOODS_KIND.infiniteEnergy
        ? COPY.pages.meOrders.infiniteEnergyTitle
        : COPY.pages.meOrders.orderTitle)
  const status = statusOf(item.status)
  const yuan = item.amountFen / 100
  return {
    outTradeNo: item.outTradeNo,
    title,
    statusText: status.text,
    statusTone: status.tone,
    amountText: '¥' + (Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)),
    timeText: agoText(item.createdAt),
  }
}

Page({
  data: {
    copy: COPY.pages.meOrders,
    navTop: 0,
    joined: false,
    loading: true,
    error: '',
    rows: [] as OrderRow[],
    nextBefore: null as number | null,
    loadingMore: false,
  },

  generation: 0,
  started: false,
  unsubMe: null as null | (() => void),

  onLoad() {
    this.setData({ navTop: navPadTop() })
    this.unsubMe = me.subscribe(() => this.onSession())
    this.onSession()
  },

  onShow() {
    this.onSession()
    if (this.data.joined && !this.started) {
      this.started = true
      void this.load()
    }
  },

  onUnload() {
    this.unsubMe?.()
    this.unsubMe = null
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    if (!this.data.joined) {
      wx.stopPullDownRefresh()
      return
    }
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    void this.onMore()
  },

  onSession() {
    const st = me.getState()
    if (st.session === 'pending') return
    const joined = me.hasJoined()
    if (!joined) {
      this.started = false
      if (this.data.joined || this.data.loading || this.data.rows.length > 0) {
        this.setData({ joined: false, loading: false, rows: [], nextBefore: null, error: '' })
      }
      return
    }
    if (!this.data.joined) this.setData({ joined: true })
    if (!this.started) {
      this.started = true
      void this.load()
    }
  },

  async load() {
    const generation = ++this.generation
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const res = await fetchOrders()
      if (generation !== this.generation) return
      this.setData({
        loading: false,
        rows: res.items.map(orderRowOf),
        nextBefore: res.nextBefore,
      })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({
        loading: false,
        error: (err as Error).message || COPY.pages.meOrders.loadFailed,
      })
    }
  },

  async onMore() {
    if (!this.data.joined || this.data.loading || this.data.loadingMore || this.data.nextBefore === null) return
    const generation = this.generation
    const before = this.data.nextBefore
    this.setData({ loadingMore: true })
    try {
      const res = await fetchOrders(before)
      if (generation !== this.generation) return
      this.setData({
        rows: this.data.rows.concat(res.items.map(orderRowOf)),
        nextBefore: res.nextBefore,
      })
    } catch (err) {
      if (generation === this.generation) {
        wx.showToast({ title: (err as Error).message || COPY.pages.meOrders.loadFailed, icon: 'none' })
      }
    } finally {
      if (generation === this.generation) this.setData({ loadingMore: false })
    }
  },

  onRetry() {
    void this.load()
  },

  onReviewLogin() {
    goPublic(ROUTES.reviewLogin.url + '?from=orders', true)
  },

  onJoin() {
    goPublic(ROUTES.join.url, true)
  },
})
