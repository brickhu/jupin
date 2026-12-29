/**
 * ⭐ **打卡提醒订阅授权**（prd §7.8.1 线 A）。
 *
 * 微信订阅消息**一次授权只能发一条**，而且必须在用户手势里调用
 * `wx.requestSubscribeMessage`。产品定的入口：**每天第一次**点成绩确认面板的
 * 「确认 / 更新战绩」按钮时顺手请求一次（`pages/index` 的 `onStateChange('confirm')`）。
 *
 * ⚠️ 一天只问一次：用本机 storage 记「上次请求的北京时间自然日」。
 *    这只控制**弹窗频率**，不参与任何业务判定（今天读没读由服务端说了算）。
 * ⚠️ 用户拒绝授权不影响确认成绩：调用方等这个 Promise 结束后照常 `confirmCheck()`。
 */
import { CHECKIN_REMINDER_TEMPLATE_ID, today } from '@jushuo/shared'

const ASKED_DAY_KEY = 'jushuo:checkin-subscribe-day'

/** 今天是否还没请求过订阅授权 */
export function shouldAskCheckinSubscribe(day: string = today()): boolean {
  try {
    return String(wx.getStorageSync(ASKED_DAY_KEY) || '') !== day
  } catch {
    /** storage 坏了不能挡住确认流程；最多再弹一次 */
    return true
  }
}

/** 记下今天已经请求过（失败也记：一天只弹一次） */
export function markCheckinSubscribeAsked(day: string = today()): void {
  try {
    wx.setStorageSync(ASKED_DAY_KEY, day)
  } catch {
    /** 存不进去最多明天 / 下次再问一次，不抛给用户 */
  }
}

let inFlight: Promise<void> | null = null

/**
 * 请求一次打卡提醒订阅授权；返回的 Promise 一定 resolve（拒绝 / 失败 / 不支持都不 reject）。
 * 同一时刻重复调用复用同一个 Promise，避免连点弹出两次。
 */
export function requestCheckinSubscribe(): Promise<void> {
  if (inFlight) return inFlight
  if (!shouldAskCheckinSubscribe()) return Promise.resolve()

  markCheckinSubscribeAsked()
  inFlight = new Promise<void>((resolve) => {
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      inFlight = null
      resolve()
    }
    if (typeof wx === 'undefined' || typeof wx.requestSubscribeMessage !== 'function') {
      finish()
      return
    }
    try {
      wx.requestSubscribeMessage({
        tmplIds: [CHECKIN_REMINDER_TEMPLATE_ID],
        success: finish,
        fail: finish,
        complete: finish,
      })
    } catch {
      finish()
    }
  })
  return inFlight
}
