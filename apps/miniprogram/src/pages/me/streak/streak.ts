import { REPAIR_LOOKBACK_DAYS, addDays } from '@jushuo/shared'
import type { RepairPlan, StreakRecordResponse } from '@jushuo/shared'

import { fetchStreakRecord } from '../../../lib/api/client'
import { syncStreak } from '../../../lib/streak-sync'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { groupedNumber, streakDaysText } from '../../../lib/number-format'
import { takePendingToast } from '../../../lib/pending-toast'
import { ROUTES, go } from '../../../lib/route'
import { repairPlanDatesTextOf, repairPlanKeyOf } from '../lib/repair-view'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「连战记录」—— 统计 + 连战日历（连战日 / 修复日 / 漏读·可点）+ 快速修复方案。
 *
 * ⚠️ 这一页不落"日历表"：连战日 / 修复日 / 漏读日与服务端现算的修复方案都由
 *    `GET /api/user/streak-record` 下发（见 services/streak-record.ts）。
 * ⚠️ 补签不在这里；补签入口在首页录音按钮的断档提醒里。
 * ⚠️ 修复必须整段：点漏读日或点快速修复方案，都跳到独立「修复结算」页，
 *    本页不拆分单日、也不自己算价格。
 */

/** 日历里的一格。空白格（每月开头对齐用）的 date 是空串 */
interface Cell {
  key: string
  day: string
  date: string
  /** ''=普通日；read=连战日；repaired=修复日；missed=可修复漏读日 */
  kind: '' | 'read' | 'repaired' | 'missed'
  isToday: boolean
}

interface RepairPlanView {
  key: string
  dates: string[]
  datesText: string
  restoredStreak: number
  costText: string
}

/** 月份加减 —— 全部走 shared 的 addDays，不在端侧碰 Date 的时区 */
function shiftMonth(month: string, delta: number): string {
  const first = month + '-01'
  return delta > 0 ? addDays(first, 32).slice(0, 7) : addDays(first, -1).slice(0, 7)
}

function monthText(month: string): string {
  return month.slice(0, 4) + COPY.messages.pages.meStreak.monthText + Number(month.slice(5, 7)) + COPY.messages.pages.meStreak.monthText2
}

function buildCells(data: StreakRecordResponse): Cell[] {
  const kindOf = new Map<string, Cell['kind']>()
  for (const d of data.days) kindOf.set(d.date, d.kind)

  const cells: Cell[] = []
  for (let i = 0; i < data.weekdayOfFirst; i++) {
    cells.push({ key: 'pad' + i, day: '', date: '', kind: '', isToday: false })
  }
  for (let i = 0; i < data.daysInMonth; i++) {
    const date = addDays(data.firstDay, i)
    cells.push({
      key: date,
      day: String(Number(date.slice(8, 10))),
      date,
      kind: kindOf.get(date) ?? '',
      isToday: date === data.today,
    })
  }
  return cells
}

function planViewsOf(plans: RepairPlan[]): RepairPlanView[] {
  return plans.map((p) => ({
    key: repairPlanKeyOf(p.dates),
    dates: p.dates,
    datesText: repairPlanDatesTextOf(p),
    restoredStreak: p.restoredStreak,
    costText: groupedNumber(p.cost),
  }))
}

Page({
  data: {
    copy: COPY.pages.meStreak,
    navTop: 0,
    loading: true,
    loaded: false,
    error: '',

    month: '',
    monthText: '',
    canPrev: true,
    canNext: false,

    streakDays: 0,
    streakText: COPY.messages.common.days0,
    streakBest: 0,
    streakBestText: COPY.messages.common.days0,
    cells: [] as Cell[],
    plans: [] as RepairPlanView[],
    repairPerDayText: COPY.messages.pages.meStreak.RepairPerDayText,
    repairWindowDays: REPAIR_LOOKBACK_DAYS,
    hasRepaired: false,
    hasMissed: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    const toast = takePendingToast()
    if (toast) wx.showToast({ title: toast, icon: 'none' })
    // 修复支付后返回本页：重新拉日历与方案（不只在 onLoad 拉）
    if (this.data.loaded && !this.data.loading) void this.load(this.data.month || undefined)
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void Promise.allSettled([
      syncStreak({ force: true }),
      this.load(this.data.month || undefined),
    ]).finally(() => wx.stopPullDownRefresh())
  },

  /** ⚠️ month 不给 = 服务端的这个月（端侧不自己算"今天"） */
  async load(month?: string) {
    this.setData({ error: '', loading: true })
    try {
      const data = await fetchStreakRecord(month)
      const cells = buildCells(data)
      this.setData({
        loading: false,
        loaded: true,
        month: data.month,
        monthText: monthText(data.month),
        canNext: data.month < data.today.slice(0, 7),
        streakDays: data.streakDays,
        streakText: streakDaysText(data.streakDays),
        streakBest: data.streakBest,
        streakBestText: streakDaysText(data.streakBest),
        cells,
        plans: planViewsOf(data.repairPlans),
        hasRepaired: cells.some((c) => c.kind === 'repaired'),
        hasMissed: cells.some((c) => c.kind === 'missed'),
      })
    } catch (err) {
      // ⚠️ 失败时保留已经画出来的日历 —— 拉不到新的不该把看到的也清掉
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onCellTap(e: WechatMiniprogram.BaseEvent) {
    const dataset = (e.currentTarget?.dataset ?? {}) as { kind?: string; date?: string }
    if (dataset.kind !== 'missed' || !dataset.date) return
    const plan = this.data.plans.find((p) => p.dates.includes(dataset.date as string))
    if (plan) this.openRepair(plan.dates)
  },

  onPlanTap(e: WechatMiniprogram.BaseEvent) {
    const index = Number((e.currentTarget?.dataset ?? {}).index)
    const plan = this.data.plans[index]
    if (plan) this.openRepair(plan.dates)
  },

  /** 进修复结算页：只把要修的整段日期带过去，价格由服务端方案重算 */
  openRepair(dates: string[]) {
    if (dates.length === 0) return
    void go(ROUTES.streakRepair.url + '?dates=' + encodeURIComponent(dates.join(',')))
  },

  onPrev() {
    void this.load(shiftMonth(this.data.month, -1))
  },

  onNext() {
    if (!this.data.canNext) return
    void this.load(shiftMonth(this.data.month, 1))
  },

  onRetry() {
    void this.load(this.data.month || undefined)
  },
})
