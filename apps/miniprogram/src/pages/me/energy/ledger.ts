import type { EnergyLedgerItem } from '@jushuo/shared'

import { fetchEnergy } from '../../../lib/api/client'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { agoText } from '../../../lib/time'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「能量流水」—— **独立一页**（用户 2026-12-18：把能量流水从能量页挪出来；能量页底部只留入口）。
 *
 * 口径（与能量页同一份来源 `GET /api/user/energy`，这里只读流水）：
 *   · reason → 文案映射固定在端侧；认不出来的一律叫「奖励」—— 加一种 reason 不逼端侧发版；
 *   · 游标翻页：`before` = 上一条的 id（不是 offset），与饼干流水同一个分页形状；
 *   · 条目样式来自共享组件 `pages/me/components/ledger-item`（饼干流水页用同一个组件）。
 * ⚠️ 这一页不展示余额（余额 / 补给在能量页）；本页只回答「能量都是怎么来的、怎么没的」。
 */

/**
 * reason → 文案。
 * ⚠️ 只映射**固定的几个**；奖励规则的 code 不在这里硬编码（那会随规则表变），
 *    统一落到「奖励」—— 用户关心的是「多了点数」，不是哪条规则发的。
 */
const REASON_TEXT: Record<string, string> = {
  purchase: COPY.messages.common.recharge,
  daily_topup: COPY.messages.pages.meEnergyLedger.reasonTextDailyTopup,
  challenge_hold: COPY.messages.pages.meEnergyLedger.reasonTextChallengeHold,
  challenge_release: COPY.messages.pages.meEnergyLedger.reasonTextChallengeRelease,
  admin: COPY.messages.common.operationsAdjustment,
  /** ⭐ 看激励视频广告补的能量（prd §7.7）—— 用户要认得出"这笔是看广告来的" */
  ad_reward: COPY.messages.pages.meEnergyLedger.reasonTextAdReward,
  /** 吃饼干换来的能量（cookie_ledger 的另一端） */
  exchange: COPY.messages.pages.meEnergyLedger.reasonTextExchange,
  /** 补签扣的能量（prd §7.8） */
  streak_makeup: COPY.messages.common.makeup,
  /** ⭐ 购买无限能量包（权益流水：delta=0，右侧显示 ∞，绿色；用户 2026-12-18） */
  infinite_pass: COPY.messages.common.buyInfinitePass,
}

interface LedgerRow {
  id: number
  label: string
  deltaText: string
  timeText: string
  /** 入账（绿）还是出账（红）—— 颜色由它决定，不由 delta 正负现算 */
  income: boolean
}

function toRow(item: EnergyLedgerItem): LedgerRow {
  /**
   * ⭐ 无限能量包购买：delta=0 的权益流水（不改点数），右侧不显示「−0」而显示 ∞（入账绿）。
   * ⚠️ 其它 delta=0 的行不存在（服务端有「没补就不写」的守卫）—— 这里按 reason 识别最稳。
   */
  if (item.reason === 'infinite_pass') {
    return { id: item.id, label: REASON_TEXT.infinite_pass ?? COPY.messages.common.buyInfinitePass, deltaText: '∞', timeText: agoText(item.createdAt), income: true }
  }
  const income = item.delta > 0
  return {
    id: item.id,
    /** ⚠️ 认不出来的一律叫「奖励」：奖励规则的 code 会变，不该硬编码在端侧 */
    label: REASON_TEXT[item.reason] ?? COPY.messages.common.reward,
    deltaText: (income ? '+' : '−') + Math.abs(item.delta),
    timeText: agoText(item.createdAt),
    income,
  }
}

Page({
  data: {
    copy: COPY.pages.meEnergyLedger,
    navTop: 0,
    loading: true,
    error: '',

    rows: [] as LedgerRow[],
    /** 还有没有更早的流水 */
    hasMore: false,
    loadingMore: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  /** 第一页流水（游标为空） */
  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const res = await fetchEnergy()
      this.setData({
        loading: false,
        rows: res.items.map(toRow),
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
      const res = await fetchEnergy(last.id)
      this.setData({
        rows: this.data.rows.concat(res.items.map(toRow)),
        hasMore: res.nextBefore !== null,
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    } finally {
      this.setData({ loadingMore: false })
    }
  },

  onRetry() {
    void this.load()
  },
})
