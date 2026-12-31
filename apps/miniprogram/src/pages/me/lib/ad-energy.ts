import { AD_ENERGY_REWARD } from '@jushuo/shared'
import type { AdEnergyResponse } from '@jushuo/shared'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「看激励视频补能量」的**纯逻辑** —— 文案与错误码映射（规格 prd §7.7）。
 *
 * ⚠️ 为什么这些要单独拎出来：页面里的 `Page({…})` 在这套测试环境里跑不起来
 *    （没有 `Page` 全局），所以凡是**能被判断对错**的东西都放在这里 ——
 *    尤其是错误码映射，它决定用户看到的是"没有广告"还是"小程序坏了"。
 *
 * ⭐ 承诺：看完一条完整的激励视频 ⇒ 按共享常量 `AD_ENERGY_REWARD` 补能量。
 *    ⚠️ 承诺与实发必须同源（服务端也按同一个常量发），
 *       否则就是官方明禁的「播放后未下发所承诺的奖励」。
 */

/** 按钮上的承诺文案 */
export function adRewardPromiseText(): string {
  return COPY.messages.pages.meLibAdEnergy.adRewardPromiseText + AD_ENERGY_REWARD + COPY.messages.pages.meLibAdEnergy.adRewardPromiseText2
}

/**
 * 激励视频错误码 → 给用户的一句话。
 *
 * ⚠️ 每种失败都展示**具体原因**（prd §7.7）：1004 无合适广告；1005 审核中；
 *    1006 驳回 / 1007 封禁 / 1008 关闭；1000 服务异常 / 1001 参数错误 /
 *    1002 单元无效 / 1003 内部错误；未知带错误码；网络失败 / 超时各有文案。
 *    不再把一切都糊成「加载失败」。
 */
export function adErrorText(errCode?: number, errMsg?: string): string {
  switch (errCode) {
    case 1004:
      return COPY.messages.pages.meLibAdEnergy.adNoFill
    case 1005:
      return COPY.messages.pages.meLibAdEnergy.adReviewing
    case 1006:
      return COPY.messages.pages.meLibAdEnergy.adRejected
    case 1007:
      return COPY.messages.pages.meLibAdEnergy.adBanned
    case 1008:
      return COPY.messages.pages.meLibAdEnergy.adClosed
    case 1000:
      return COPY.messages.pages.meLibAdEnergy.adServiceError
    case 1001:
      return COPY.messages.pages.meLibAdEnergy.adParamError
    case 1002:
      return COPY.messages.pages.meLibAdEnergy.adUnitInvalid
    case 1003:
      return COPY.messages.pages.meLibAdEnergy.adInternalError
    default: {
      /** 微信没给可识别的码时，至少从 errMsg 里分出「超时」和「网络」 */
      const msg = String(errMsg ?? '').trim()
      if (/timeout|超时/i.test(msg)) return COPY.messages.pages.meLibAdEnergy.adTimeout
      if (/not\s*loaded|未加载|not\s*ready/i.test(msg)) return COPY.messages.pages.meLibAdEnergy.adNotLoaded
      if (/network|网络|request:fail|connect|ECONN|ENOTFOUND|socket/i.test(msg)) {
        return COPY.messages.pages.meLibAdEnergy.adNetworkError
      }
      if (typeof errCode === 'number' && Number.isFinite(errCode) && errCode > 0) {
        return (
          COPY.messages.pages.meLibAdEnergy.adUnknownCodePrefix +
          errCode +
          COPY.messages.pages.meLibAdEnergy.adUnknownCodeSuffix
        )
      }
      return COPY.messages.pages.meLibAdEnergy.adUnknown
    }
  }
}

/** show/load reject / onError 给的对象形状不统一：统一成一句具体原因 */
export interface AdFailureLike {
  errCode?: number
  errMsg?: string
  message?: string
}

export function adFailureText(err?: AdFailureLike | null): string {
  return adErrorText(err?.errCode, err?.errMsg ?? err?.message)
}

/** 看门狗超时（没有回调、没有错误码）的文案 */
export function adTimeoutText(): string {
  return COPY.messages.pages.meLibAdEnergy.adTimeout
}

/** 发奖请求失败（网络 / 超时 / 服务异常）时，用请求层给出的具体原因 */
export function adClaimErrorText(err: unknown): string {
  const msg =
    err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message.trim()
      : typeof err === 'string'
        ? err.trim()
        : ''
  return msg || COPY.messages.pages.meLibAdEnergy.adClaimErrorFallback
}

/**
 * 发奖结果 → toast 文案。
 *
 * ⚠️ 三种结果分得很清楚（见 `AdEnergyResponse` 的说明）：
 *    · 真补了         → 「能量补给 N%」（N 来自共享常量 AD_ENERGY_REWARD，用户 2026-12-18）
 *    · **重放 / 已满** → `null`（**不弹**）：已经在账上了，再说一次是假的
 *    · 太近 / 失败    → 各自一句话
 *
 * ⚠️ `ok === false` 走 toast 而不是静默：用户刚看完一条广告，
 *    让他毫无反馈地回到页面是最糟的处理（他只会以为功能坏了）。
 */
export function adRewardToast(res: AdEnergyResponse): string | null {
  /** ⭐ 成功 toast：「能量补给 N%」—— 数字来自 shared 常量，与承诺同源（用户 2026-12-18） */
  if (res.ok && res.pending) return COPY.messages.pages.meLibAdEnergy.adPendingToast
  if (res.ok && res.energyGained > 0) return COPY.messages.pages.meLibAdEnergy.adRewardToast + AD_ENERGY_REWARD + '%'
  if (res.ok) return null
  if (res.reason === 'too-soon') return COPY.messages.pages.meLibAdEnergy.adRewardToast2
  return COPY.messages.pages.meLibAdEnergy.adRewardToast3
}

/**
 * 「看完了但没发到账」—— 兜底文案。
 *
 * ⚠️⚠️ 这句是为**官方红线**准备的：播放后不下发承诺的奖励是二级违规。
 *    所以这条路必须**既诚实又给出路**：告诉用户我们记着这笔、稍后会补，
 *    而不是让他以为自己白看了 —— 而这句话下面那三个函数**真的把它记下来并补发**，
 *    文案与机制必须成对存在（只写文案不写机制就是骗人）。
 */
export function adClaimFailedText(): string {
  return COPY.messages.pages.meLibAdEnergy.adClaimFailedText
}

/* ------------------------------------------------------------------ */
/* 待补发的请求 —— 「承诺了必须发」的执行机制                            */
/* ------------------------------------------------------------------ */

/** 存在本地的那串 requestId —— ⚠️ 用数组：极端情况下可能积压不止一笔 */
const PENDING_KEY = 'ad_energy_pending'

/**
 * 最多记几笔。
 * ⚠️ 有上限是**为了让坏数据不会永久占着存储**：真积压到 5 笔，
 *    说明网络或服务端出了大事，那时更该让人看见（而不是无限往本地塞）。
 */
const PENDING_MAX = 5

/**
 * 读出待补发的 requestId。
 *
 * ⚠️ **绝不抛**：这是本地存储，可能是老版本写的、可能被手工改坏
 *    （同一个键在开发者工具里是被测试账号共享的）。
 *    读坏了就当"没有待补"，绝不能让它把能量页整个拦下。
 */
export function readPendingClaims(): string[] {
  try {
    const raw: unknown = wx.getStorageSync(PENDING_KEY)
    if (!raw) return []
    const arr: unknown = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    if (!Array.isArray(arr)) return []
    return arr.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(0, PENDING_MAX)
  } catch {
    return []
  }
}

/** 记下一笔"看完了但没发到账"的 requestId（重复记不会变成两条） */
export function rememberPendingClaim(requestId: string): void {
  if (!requestId) return
  const next = readPendingClaims().filter((id) => id !== requestId)
  next.push(requestId)
  try {
    wx.setStorageSync(PENDING_KEY, next.slice(-PENDING_MAX))
  } catch {
    /* 存储满了 / 被禁用：记不下就算了 —— 发奖这条主路不该被它拖垮 */
  }
}

/** 补发成功后抹掉这一笔 */
export function forgetPendingClaim(requestId: string): void {
  try {
    wx.setStorageSync(
      PENDING_KEY,
      readPendingClaims().filter((id) => id !== requestId),
    )
  } catch {
    /* 同上：抹不掉最多下次再补一次，而补发是幂等的（同一个 requestId） */
  }
}
