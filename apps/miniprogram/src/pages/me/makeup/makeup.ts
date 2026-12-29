import { COOKIES_PER_MAKEUP_DAY } from '@jushuo/shared'

import { makeUpStreak } from '../../../lib/api/client'
import { refreshMe } from '../../../lib/join'
import { getState } from '../../../lib/store'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { groupedNumber } from '../../../lib/number-format'
import { openCookiesPage } from '../../../lib/challenges'
import { markPendingToast } from '../../../lib/pending-toast'
import { HOME_URL, back } from '../../../lib/route'
import {
  makeupFailureTextOf,
  makeupTimelineOf,
  makeupUnavailableTextOf,
  type MakeupTimelineCell,
} from '../lib/makeup-page'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「补签」页 —— 断档后从首页录音按钮的补签提醒进入（prd §7.8）。
 *
 * ⚠️ 补签状态由 /me 的 `streak.makeup` 下发（服务端算，端侧不算 lastReadDate）；
 *    本页只展示缺口日期轴与结算，支付后回首页，连战状态由服务端更新。
 * ⚠️ 补签后今天还要读一句：页面底部必须保留这句话，不能写成"连战已恢复"。
 */
Page({
  data: {
    copy: COPY.pages.meMakeup,
    navTop: 0,
    loading: true,
    loaded: false,
    error: '',
    /** 不可补时的说明（空 = 正常补签态） */
    blockedText: '',

    gapDays: 0,
    cost: 0,
    costText: '0',
    perDayText: String(COOKIES_PER_MAKEUP_DAY),
    payText: '',
    cells: [] as MakeupTimelineCell[],
    lastReadText: '',

    balance: 0,
    balanceText: '0',
    afterBalanceText: '0',
    shortfall: 0,
    shortfallText: '0',
    canPay: false,
    paying: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    // 首次进入由 onLoad 加载；之后从饼干页返回时刷新余额与资格
    if (this.data.loaded && !this.data.paying) void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  async load() {
    this.setData({ error: '' })
    try {
      await refreshMe()
      const user = getState().userInfo
      const makeup = user?.streak?.makeup
      const balance = user?.cookies?.balance ?? 0
      if (!makeup || !makeup.ok || makeup.gapDates.length === 0) {
        this.setData({
          loading: false,
          loaded: true,
          blockedText: makeupUnavailableTextOf(makeup?.reason),
          canPay: false,
          cells: [],
        })
        return
      }
      const timeline = makeupTimelineOf(makeup.gapDates)
      const after = Math.max(0, balance - makeup.cost)
      const shortfall = Math.max(0, makeup.cost - balance)
      this.setData({
        loading: false,
        loaded: true,
        blockedText: '',
        gapDays: makeup.gapDays,
        cost: makeup.cost,
        costText: groupedNumber(makeup.cost),
        payText: COPY.messages.common.confirmPayPrefix + groupedNumber(makeup.cost) + COPY.messages.common.cookieSuffix,
        cells: timeline.cells,
        lastReadText: timeline.lastReadText,
        balance,
        balanceText: groupedNumber(balance),
        afterBalanceText: groupedNumber(after),
        shortfall,
        shortfallText: groupedNumber(shortfall),
        canPay: shortfall <= 0,
      })
    } catch (err) {
      this.setData({ loading: false, loaded: true, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onRetry() {
    this.setData({ loading: true })
    void this.load()
  },

  /** 支付饼干补签；成功后回首页并让首页弹提示 */
  async onPay() {
    if (this.data.paying || !this.data.canPay) return
    this.setData({ paying: true })
    try {
      const r = await makeUpStreak()
      if (r.ok) {
        await refreshMe().catch(() => {})
        markPendingToast(COPY.messages.pages.meMakeup.onPay + r.gapDays + COPY.messages.pages.meMakeup.onPay2)
        this.setData({ paying: false })
        /**
         * 回首页：正常情况是从首页压进来的，navigateBack 回原位；
         * 栈异常时退回首页（Home URL 入口只在 route.ts 写一次）。
         */
        wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: HOME_URL }) })
        return
      }
      wx.showToast({ title: makeupFailureTextOf(r.reason, r.shortfall), icon: 'none' })
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.pages.meMakeup.onPay3, icon: 'none' })
    } finally {
      this.setData({ paying: false })
    }
  },

  onGoCookies() {
    openCookiesPage()
  },

  onBackHome() {
    back()
  },
})
