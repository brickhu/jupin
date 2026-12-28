import { COOKIES_PER_REPAIR_DAY } from '@jushuo/shared'

import { fetchStreakRecord, repairStreak } from '../../../lib/api/client'
import { refreshMe } from '../../../lib/join'
import { getState } from '../../../lib/store'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { groupedNumber } from '../../../lib/number-format'
import { openCookiesPage } from '../../../lib/challenges'
import { markPendingToast } from '../../../lib/pending-toast'
import { ROUTES, back } from '../../../lib/route'
import {
  findRepairPlan,
  parseRepairDatesParam,
  repairDateGroupsOf,
  repairFailureTextOf,
} from '../lib/repair-view'

/**
 * ⭐ 「修复结算」页 —— 整段修复的二级结算页（prd §7.8）。
 *
 * ⚠️ 修复必须整段：本页只展示/支付服务端下发的完整方案，不提供单日修复。
 * ⚠️ 方案从 `GET /api/user/streak-record` 的 `repairPlans` 里按 dates 精确匹配，
 *    金额与恢复后的连战天数都信服务端；支付成功回到连战日历。
 */
Page({
  data: {
    navTop: 0,
    loading: true,
    loaded: false,
    error: '',
    dates: [] as string[],

    chips: [] as string[],
    days: 0,
    daysText: '0 天',
    currentStreak: 0,
    restoredStreak: 0,
    cost: 0,
    costText: '0',
    perDayText: String(COOKIES_PER_REPAIR_DAY),
    payText: '',
    noteText: '',

    balanceText: '0',
    afterBalanceText: '0',
    shortfall: 0,
    shortfallText: '0',
    canPay: false,
    paying: false,
  },

  onLoad(options?: Record<string, string | undefined>) {
    this.setData({
      navTop: navPadTop(),
      dates: parseRepairDatesParam(options?.dates),
    })
    void this.load()
  },

  onShow() {
    if (this.data.loaded && !this.data.paying) void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  async load() {
    this.setData({ error: '' })
    try {
      const [, record] = await Promise.all([
        refreshMe().catch(() => null),
        fetchStreakRecord(),
      ])
      const plan = findRepairPlan(record.repairPlans, this.data.dates)
      if (!plan) {
        this.setData({
          loading: false,
          loaded: true,
          error: '这个修复方案已失效，请返回刷新后再试',
          canPay: false,
        })
        return
      }
      const balance = getState().userInfo?.cookies?.balance ?? 0
      const after = Math.max(0, balance - plan.cost)
      const shortfall = Math.max(0, plan.cost - balance)
      this.setData({
        loading: false,
        loaded: true,
        error: '',
        dates: plan.dates,
        chips: repairDateGroupsOf(plan.dates),
        days: plan.days,
        daysText: plan.days + ' 天',
        currentStreak: record.streakDays,
        restoredStreak: plan.restoredStreak,
        cost: plan.cost,
        costText: groupedNumber(plan.cost),
        payText: '确认支付 ' + groupedNumber(plan.cost) + ' 饼干',
        noteText: '修复后，这 ' + plan.days + ' 天记为已读。',
        balanceText: groupedNumber(balance),
        afterBalanceText: groupedNumber(after),
        shortfall,
        shortfallText: groupedNumber(shortfall),
        canPay: shortfall <= 0,
      })
    } catch (err) {
      this.setData({
        loading: false,
        loaded: true,
        error: (err as Error).message || '加载失败',
        canPay: false,
      })
    }
  },

  onRetry() {
    this.setData({ loading: true })
    void this.load()
  },

  async onPay() {
    if (this.data.paying || !this.data.canPay || this.data.error) return
    this.setData({ paying: true })
    try {
      const r = await repairStreak(this.data.dates)
      if (r.ok) {
        await refreshMe().catch(() => {})
        markPendingToast('连战已恢复为 ' + r.restoredStreak + ' 天')
        this.setData({ paying: false })
        wx.navigateBack({
          delta: 1,
          fail: () => wx.redirectTo({ url: ROUTES.streak.url }),
        })
        return
      }
      wx.showToast({ title: repairFailureTextOf(r.reason, r.shortfall), icon: 'none' })
      // 余额不足 / 方案失效（别处已变）都刷新一次，页面状态以服务端为准
      await this.load()
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '修复失败', icon: 'none' })
    } finally {
      this.setData({ paying: false })
    }
  },

  onGoCookies() {
    openCookiesPage()
  },

  onBack() {
    back()
  },
})
