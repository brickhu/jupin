import {
  COOKIE_RECHARGE,
  GOODS_KIND,
  cookieRechargePriceFen,
  explainXpayError,
  isValidCookieRechargeQuantity,
  normalizeCookieRechargeQuantity,
  normalizeLevel,
} from '@jushuo/shared'
import type { CookieLedgerItem, ShopGoodsItem, VirtualPayData } from '@jushuo/shared'

import {
  checkShopOrder,
  createShopOrder,
  fetchCookies,
  fetchShopGoods,
} from '../../../lib/api/client'
import { applyCookieWallet } from '../../../lib/store'
import { navPadTop, notifyNavScroll } from '../../../lib/nav'
import { agoText } from '../../../lib/time'
import { compactNumber } from '../../../lib/number-format'
import { COPY } from '../../../copy/zh-CN'
import { ENV, PLATFORM } from '../../../config'
import { virtualPaymentPlatformError } from '../../../lib/env-routing'

/**
 * ⭐ 「我的饼干」—— **余额卡 + 流水**。
 *
 * ## 为什么这一页存在
 *
 * 🍪 是**全站唯一的累计值**（三维成长值 2026-10 整体废除，见 prd §7.6）。
 * 用户要能回答两个问题，这一页就是答案：
 *   · 「我一共攒了多少」→ 余额卡（**两个位置**：可用 + 累计获得）
 *   · 「这些是哪来的」  → 流水
 *
 * ⚠️⚠️ **两个数缺一不可**：只给"可用"的话，换过一次能量就会看起来像**退步**
 *    （损失厌恶）；而「累计获得」是那条**只增**的进步线 —— 它才是"我在变好"的证据。
 *
 * ## 口径
 *
 * ⚠️ 这一页**不自己算余额**：全部来自服务端（`GET /api/user/cookies`）——
 *    本地维护一份必然漂移，而"余额对不上"是最难查的一类问题。
 * ⚠️ 换完能量之后回到这一页要看到新数：`onShow` 会重新拉一次（见那里的说明）。
 */

/**
 * reason → 文案。
 *
 * ⚠️ 只映射**固定的几个**；认不出来的一律叫「奖励」——
 *    加一种 reason 不该逼着端侧发版（与能量页那条规矩一样）。
 */
const REASON_TEXT: Record<string, string> = {
  streak_makeup: COPY.messages.pages.meCookies.reasonTextStreakMakeup,
  streak_repair: COPY.messages.pages.meCookies.reasonTextStreakRepair,
  exchange: COPY.messages.common.replenishEnergy,
  /** ⭐ 微信虚拟货币「饼干」充值（1 元 = 100 饼干）到账 */
  purchase: COPY.messages.common.recharge,
  admin: COPY.messages.common.operationsAdjustment,
}

/** 朗读得分的行：新句 / 重读 + 难度（「挑战新句 · A2」） */
function conquerLabel(item: CookieLedgerItem): string {
  /** ⭐ 难度已经是标签（A1..C2） */
  const lv = normalizeLevel(item.difficulty ?? null)
  const level = lv === null ? '' : ' · ' + lv
  return (item.isNew === false ? COPY.messages.pages.meCookies.conquerLabel : COPY.messages.pages.meCookies.conquerLabel2) + level
}

interface LedgerRow {
  id: number
  label: string
  deltaText: string
  timeText: string
  /** 入账（绿）还是出账（灰）—— 颜色由它决定，不由 delta 正负现算 */
  income: boolean
}

function toRow(item: CookieLedgerItem): LedgerRow {
  const income = item.delta > 0
  /**
   * ⚠️⚠️ 时间用 **achievedAt**（成就发生的那一刻），不是 `createdAt`（入账时刻）。
   *
   * 为什么：**兜底清扫会补跑结算** —— 一条 9/28 的提交可能在 10/6 才被补上。
   * 那时 `createdAt` 是"刚刚"，用户会以为"我刚才那次 54 分发了 10 块"，
   * 进而以为规则算错了（实际那条提交本来就得了 90.3 分）。
   * ⇒ 出账（换能量）没有 achievedAt，自然退回 createdAt。
   */
  const at = item.achievedAt ?? item.createdAt
  return {
    id: item.id,
    /** ⭐ 文案与设计稿对齐：挑战新句/重读挑战 + 难度；补签/换能量各自成词 */
    label: item.reason === 'conquer' ? conquerLabel(item) : (REASON_TEXT[item.reason] ?? COPY.messages.common.reward),
    // ⚠️ 出账用**减号**（−，U+2212）而不是连字符：它和数字同宽，右对齐时才不歪
    deltaText: (income ? '+' : '−') + Math.abs(item.delta),
    timeText: agoText(at),
    income,
  }
}

/**
 * 支付成功后等「余额涨上来」—— 与能量页同一个节奏（最多 5 次 × 2 秒）。
 * ⚠️ 不是到账依据：先 `checkShopOrder` 让服务端向微信查单、发货；到账以服务端余额为准。
 */
async function waitCookiesArrival(outTradeNo: string, beforeBalance: number): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const checked = await checkShopOrder(outTradeNo).catch(() => {
      /* 查单只是顺手推一把；到账了下面那次 fetchCookies 照样能看到 */
      return null
    })
    if (checked?.delivered) return true
    try {
      const res = await fetchCookies()
      applyCookieWallet(res.cookies)
      if (res.cookies.balance > beforeBalance) return true
    } catch {
      /* 拉不到就再试一次；真的不到账由服务端 cron 兜底 */
    }
  }
  return false
}

/**
 * 拉起微信虚拟支付（代币充值 / `short_series_coin`）——
 * 与能量页同一条超时兜底：success / fail 都可能永远不来。
 */
function requestVirtualPayment(payData: VirtualPayData): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof wx.requestVirtualPayment !== 'function' || !wx.canIUse('requestVirtualPayment')) {
      reject(new Error(COPY.messages.common.wxPayUnsupported))
      return
    }
    let settled = false
    const done = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      done(() =>
        reject(
          new Error(
            COPY.messages.common.payNoResult +
              COPY.messages.common.retryIfUnpaid,
          ),
        ),
      )
    }, 90_000)
    try {
      wx.requestVirtualPayment({
        ...(payData as unknown as WechatMiniprogram.RequestVirtualPaymentOption),
        success: () => done(resolve),
        fail: (err) =>
          done(() =>
            reject(new Error(explainXpayError((err as { errCode?: number }).errCode, err.errMsg))),
          ),
      })
    } catch (err) {
      done(() => reject(err instanceof Error ? err : new Error(String(err))))
    }
  })
}

/** 价格统一「¥1」/「¥1.50」——整数元不带小数 */
function yuanText(fen: number): string {
  const yuan = fen / 100
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
}

Page({
  data: {
    copy: COPY.pages.meCookies,
    navTop: 0,
    loading: true,
    error: '',

    /** 可用（可花）—— 卡上那个大数字 */
    balance: 0,
    /** 格式化后的余额（1.1k / 100k / 1m） */
    balanceText: '0',
    /** 累计获得（只增）—— 卡上那行小字。⚠️ 它永远不会变小 */
    total: 0,

    /**
     * ⭐ 充值：`kind === 'cookies'` 的 goods 行只当**单位 / 计价锚点**（100 个 = ¥1），
     * 用户可以在输入框里选择数量（100 起、按 100 递增、单次最多 10000）。
     * ⚠️ 单价从 `/shop/goods` 来（不在端侧写死）；端侧只算「应付 ¥N」的预览，金额以服务端为准。
     */
    cookieUnit: null as ShopGoodsItem | null,
    rechargeQty: COOKIE_RECHARGE.min as number,
    rechargeQtyText: String(COOKIE_RECHARGE.min),
    rechargePriceText: '1',
    rechargeCanPay: false,
    rechargeCanMinus: false,
    rechargeCanPlus: false,
    rechargeMin: COOKIE_RECHARGE.min,
    rechargeStep: COOKIE_RECHARGE.step,
    rechargeMax: COOKIE_RECHARGE.max,
    paying: false,

    rows: [] as LedgerRow[],
    /** 还有没有更早的流水 */
    hasMore: false,
    loadingMore: false,
  },

  /** 充值/账单页加载序号：旧请求晚到不能覆盖新余额与流水 */
  loadSeq: 0,

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /**
   * ⚠️ `onShow` 要重新拉一次：用户可能是去能量页换完能量**再返回**这一页的，
   *    而那时余额已经变了。不重拉的话他会看到换之前的数字，
   *    而"余额对不上"比"慢一点"糟糕得多。
   * ⚠️ `onLoad` 已经拉过一次，这里再拉是**有意的重复**（第二次通常命中网络缓存）。
   */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  onUnload() {
    this.loadSeq += 1
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh())
  },

  /** 余额 + 第一页流水。品牌页面的「一次拉完」——不要拆成两个先后到达的空白 */
  async load() {
    const seq = ++this.loadSeq
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    /**
     * 商品配置是附属内容，与余额/流水互不依赖；两路同时发起，
     * 但商品失败仍按原来的口径静默降级，不影响余额和流水。
     */
    const shopTask = fetchShopGoods().catch(() => null)
    try {
      const res = await fetchCookies()
      if (seq !== this.loadSeq) return
      /** 页面拿到的余额/累计值写回全局，充值成功后无需再单独请求 `/me` */
      applyCookieWallet(res.cookies)
      this.setData({
        loading: false,
        balance: res.cookies.balance,
        balanceText: compactNumber(res.cookies.balance),
        total: res.cookies.total,
        rows: res.items.map(toRow),
        hasMore: res.nextBefore !== null,
      })
      /**
       * ⚠️ 充值区是附属内容：商品列表拉不到不能让余额 / 流水也整页失败 ——
       *    保留已画出的内容（或先不显示充值区），下次 load 再试。
       */
      const shop = await shopTask
      if (seq !== this.loadSeq) return
      if (shop) {
        const unit = shop.items.find((g) => g.kind === GOODS_KIND.cookies) ?? null
        if (!unit) {
          this.setData({ cookieUnit: null, rechargeCanPay: false })
        } else {
          /** 重新加载（例如支付回来 onShow）时保留用户选的数量，非法值收成合法档 */
          const prev = this.data.cookieUnit ? Number(this.data.rechargeQty) : COOKIE_RECHARGE.min
          this.setRecharge(unit, normalizeCookieRechargeQuantity(prev))
        }
      }
      /* 商品拉不到就先没有充值入口；余额与流水照常可看 */
    } catch (err) {
      if (seq !== this.loadSeq) return
      // ⚠️ 失败时保留已经画出来的内容 —— 拉不到新的不该把看到的也清掉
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
      const res = await fetchCookies(last.id)
      this.setData({
        rows: this.data.rows.concat(res.items.map(toRow)),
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

  /** ⭐ 按数量刷新充值区的「应付 ¥N / 能否支付」 */
  setRecharge(unit: ShopGoodsItem, qty: number, keepText = false) {
    const priceFen = cookieRechargePriceFen(qty, unit.amount, unit.priceFen)
    this.setData({
      cookieUnit: unit,
      rechargeQty: qty,
      ...(keepText ? {} : { rechargeQtyText: String(qty) }),
      rechargePriceText: yuanText(priceFen),
      rechargeCanPay: unit.sellable && isValidCookieRechargeQuantity(qty),
      rechargeCanMinus: qty > COOKIE_RECHARGE.min,
      rechargeCanPlus: qty < COOKIE_RECHARGE.max,
    })
  },

  /** ＋ / −：每次 ±100，夹在 [100, 10000] */
  onRechargeStep(e: WechatMiniprogram.BaseEvent) {
    const unit = this.data.cookieUnit
    if (!unit) return
    const dir = Number((e.currentTarget.dataset as { dir?: string }).dir) || 0
    if (!dir) return
    const current = Number(this.data.rechargeQty)
    /**
     * ⚠️ 输入框里可能是非法值（空 / 不是 100 的倍数）：先收整再走一步。
     *    向上收整后 = 目标档，所以「+」直接到它；「−」则先夹回最小档。
     */
    const base = isValidCookieRechargeQuantity(current)
      ? current
      : normalizeCookieRechargeQuantity(current)
    const next =
      dir > 0 && !isValidCookieRechargeQuantity(current)
        ? base
        : Math.min(
            COOKIE_RECHARGE.max,
            Math.max(COOKIE_RECHARGE.min, base + dir * COOKIE_RECHARGE.step),
          )
    this.setRecharge(unit, next)
  },

  /** 输入框：只收数字；输入过程中即使不是 100 的倍数也暂时显示（失焦时向上收整） */
  onRechargeInput(e: WechatMiniprogram.Input) {
    const unit = this.data.cookieUnit
    if (!unit) return
    const text = String(e.detail.value ?? '').replace(/[^\d]/g, '').slice(0, 6)
    const qty = Number(text)
    this.setData({
      rechargeQtyText: text,
      rechargeQty: text === '' ? 0 : qty,
      rechargePriceText: text === ''
        ? '0'
        : yuanText(cookieRechargePriceFen(qty, unit.amount, unit.priceFen)),
      rechargeCanPay: text !== '' && unit.sellable && isValidCookieRechargeQuantity(qty),
      rechargeCanMinus: text !== '' && Number.isFinite(qty) && qty > COOKIE_RECHARGE.min,
      rechargeCanPlus: text === '' || (Number.isFinite(qty) && qty < COOKIE_RECHARGE.max),
    })
  },

  /** 输入框失焦：空 / 太小 → 100；不是 100 的整数倍 → 向上收整；太大 → 10000 */
  onRechargeBlur() {
    const unit = this.data.cookieUnit
    if (!unit) return
    const raw = Number(this.data.rechargeQtyText)
    const qty = normalizeCookieRechargeQuantity(Number.isFinite(raw) ? raw : COOKIE_RECHARGE.min)
    this.setRecharge(unit, qty)
  },

  /**
   * ⭐ 充值（微信虚拟货币「饼干」代币充值）：
   *   下单（数量 / 金额由服务端算）→ 拉起 `wx.requestVirtualPayment(mode: short_series_coin)` →
   *   轮询 checkShopOrder（服务端查单 + 扣微信侧代币 + 写本地账本）→ 刷新余额。
   *
   * ⚠️ 支付成功回调**不作为发货依据**；到账只认服务端查单后写进 `cookie_ledger` 的余额。
   * ⚠️ 端侧只传数量（100 的整数倍），**不传金额** —— 金额由服务端按 1 元 = 100 饼干算。
   */
  async onRecharge() {
    const unit = this.data.cookieUnit
    const qty = Number(this.data.rechargeQty)
    if (!unit || this.data.paying) return
    if (!unit.sellable) {
      wx.showToast({ title: COPY.messages.pages.meCookies.onRechargeTitle, icon: 'none' })
      return
    }
    if (!isValidCookieRechargeQuantity(qty)) {
      const normalized = normalizeCookieRechargeQuantity(qty)
      this.setRecharge(unit, normalized)
      wx.showToast({ title: COPY.messages.pages.meCookies.onRecharge + normalized + COPY.messages.common.countSuffix, icon: 'none' })
      return
    }

    const paymentError = virtualPaymentPlatformError(PLATFORM, ENV === 'dev' ? 1 : 0)
    if (paymentError) {
      if (PLATFORM === 'mac' || PLATFORM === 'macos') {
        wx.showModal({
          title: '请在手机端下单',
          content: 'Mac 微信客户端暂不支持小程序虚拟支付。请在你自己的 iPhone 或 Android 手机上打开句拼，再自行选择商品下单。',
          showCancel: false,
          confirmText: COPY.messages.common.gotIt,
        })
      } else {
        wx.showToast({ title: paymentError, icon: 'none', duration: 3000 })
      }
      return
    }

    this.setData({ paying: true })
    const beforeBalance = this.data.balance
    try {
      const order = await createShopOrder(unit.code, qty)
      /** mock 通道（本地）：服务端当场记账已完成，不拉支付 */
      if (!order.mockPaid) await requestVirtualPayment(order.payData)
      const arrived = await waitCookiesArrival(order.outTradeNo, beforeBalance)
      await this.load()
      if (!arrived) {
        wx.showToast({ title: COPY.messages.common.paySuccessDelayed, icon: 'none', duration: 2600 })
      } else {
        wx.showToast({ title: COPY.messages.common.receivedPlus + order.points + COPY.messages.common.cookieSuffix, icon: 'none' })
      }
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.payFailed, icon: 'none', duration: 2600 })
    } finally {
      this.setData({ paying: false })
    }
  },

  /**
   * ⭐ 去能量页 —— 「吃饼干补充能量」那句隐喻的落脚点。
   * ⚠️ 只在**够换 1 点**时才给这个入口：不够就是白跑一趟。
   */
  onOpenEnergy() {
    void wx.navigateTo({ url: '/pages/me/energy/energy' })
  },
})
