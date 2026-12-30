/**
 * ⭐ **打卡提醒订阅授权**（prd §7.8.1 线 A）。
 *
 * 微信订阅消息**一次授权只能发一条**，而且必须在用户手势里调用
 * `wx.requestSubscribeMessage`。产品定的入口：**每天第一次**点成绩确认面板的
 * 「确认 / 更新战绩」按钮时顺手请求一次（`pages/index` 的 `onStateChange('confirm')`）。
 *
 * ⚠️ 一天只问一次：**成功弹出并完成选择后**才用本机 storage 记「上次请求的北京时间自然日」。
 *    接口失败（模板异常 / 非点击调用等）不记，下一次确认仍可重试；失败原因写日志便于排查。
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

/** 记下今天已经请求过（只在成功弹出并完成选择后调用） */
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

  /**
   * ⚠️ 先建 Promise 并把 inFlight 指到它，再调微信接口：
   *    `wx.requestSubscribeMessage` 的回调可能是同步的（测试桩 / 异常路径），
   *    先 `inFlight = new Promise(executor)` 会在 executor 里先清空、随后又被赋值覆盖，
   *    导致后续再也不会发起订阅请求。
   */
  let resolvePromise!: () => void
  const task = new Promise<void>((resolve) => {
    resolvePromise = resolve
  })
  inFlight = task
  let done = false
  const finish = (asked: boolean): void => {
    if (done) return
    done = true
    if (asked) markCheckinSubscribeAsked()
    if (inFlight === task) inFlight = null
    resolvePromise()
  }
  if (typeof wx === 'undefined' || typeof wx.requestSubscribeMessage !== 'function') {
    finish(false)
    return task
  }
  try {
    wx.requestSubscribeMessage({
      tmplIds: [CHECKIN_REMINDER_TEMPLATE_ID],
      success: (res: Record<string, unknown>) => {
        console.info(
          '[checkin-subscribe] 订阅结果：' + String(res?.[CHECKIN_REMINDER_TEMPLATE_ID] ?? 'ok'),
        )
        finish(true)
      },
      fail: (err: { errCode?: number; errMsg?: string }) => {
        console.warn(
          '[checkin-subscribe] requestSubscribeMessage 失败：' +
            String(err?.errCode ?? '') +
            ' ' +
            String(err?.errMsg ?? ''),
        )
        /** ⚠️ 接口失败不是用户拒绝：不记今天已问，下一次确认可以重试 */
        finish(false)
      },
    })
  } catch (err) {
    console.warn(
      '[checkin-subscribe] requestSubscribeMessage 异常：' +
        String((err as Error)?.message || err),
    )
    finish(false)
  }
  return task
}
