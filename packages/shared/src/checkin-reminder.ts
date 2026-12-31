/**
 * ⭐ **打卡提醒（微信订阅消息）的共享配置** —— prd §7.8.1 线 A。
 *
 * 模板 `打卡提醒`（编号 12911）的字段：
 *   thing1  活动名称 —— 固定文案
 *   number2 已打卡天数 —— 当前连战天数（users.streak_days）
 *   thing3  温馨提示 —— 有未读通知时「你有 N 条新通知」，没有时固定「好英语的起点就是开口说」
 *
 * ⚠️ 模板 ID / 文案是**契约**：改了就要同步微信公众平台的模板配置，
 *    否则发送会直接报参数字段错误（43101 / 47003 一类）。
 * ⚠️ 时间窗口固定按**北京时间** 18:00–18:59 切；服务端容器跑在 UTC，
 *    所以不能用 `getHours()`，必须先加 `APP_TZ_OFFSET_MINUTES` 再取 UTC 时分。
 */
import { APP_TZ_OFFSET_MINUTES } from './day'

/** 微信公众平台「打卡提醒」模板 ID（2026-12-29 添加） */
export const CHECKIN_REMINDER_TEMPLATE_ID = 'rak1vQqHyFycH9FG6gQCtw1hChw90q03dML_jHE82G8'

/** 点击提醒消息回到首页（今日挑战） */
export const CHECKIN_REMINDER_PAGE = 'pages/index/index'

/** {{thing1.DATA}} 固定文案（thing 字段上限 20 字） */
export const CHECKIN_REMINDER_ACTIVITY = '金句跟读，每日挑战'
/** {{thing3.DATA}} 没有未读通知时的固定文案（thing 字段上限 20 字） */
export const CHECKIN_REMINDER_NO_NOTICE = '好英语的起点就是开口说'

/** 下发窗口：北京时间 18:00（含）— 19:00（不含） */
export const CHECKIN_REMINDER_START_MINUTE = 18 * 60
export const CHECKIN_REMINDER_END_MINUTE = 19 * 60
/** 一个小时内分成 60 个分钟槽位 */
export const CHECKIN_REMINDER_SLOT_COUNT = 60

export interface CheckinReminderMessageData {
  thing1: { value: string }
  number2: { value: string }
  thing3: { value: string }
}

/**
 * 组装订阅消息的 `data`。
 * @param streakDays 当前连续打卡天数（负数 / 非数字按 0 兜底）
 * @param unreadCount 当前未读通知数；> 0 时 thing3 显示「你有 N 条新通知」，否则用固定文案
 */
export function checkinReminderData(
  streakDays: number,
  unreadCount = 0,
): CheckinReminderMessageData {
  const days = Number.isFinite(streakDays) ? Math.max(0, Math.trunc(streakDays)) : 0
  const unread = Number.isFinite(unreadCount) ? Math.max(0, Math.trunc(unreadCount)) : 0
  return {
    thing1: { value: CHECKIN_REMINDER_ACTIVITY },
    number2: { value: String(days) },
    thing3: {
      value: unread > 0 ? `你有 ${unread} 条新通知` : CHECKIN_REMINDER_NO_NOTICE,
    },
  }
}

/** 某个时刻在北京时间当天是第几分钟（0..1439） */
export function appMinuteOfDay(now: Date = new Date()): number {
  const shifted = new Date(now.getTime() + APP_TZ_OFFSET_MINUTES * 60_000)
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
}

/**
 * 是否处于下发窗口；在窗口内返回「18 点这一小时里的第几分钟」（0..59），
 * 不在窗口返回 null。
 */
export function checkinReminderMinute(now: Date = new Date()): number | null {
  const minute = appMinuteOfDay(now)
  if (minute < CHECKIN_REMINDER_START_MINUTE || minute >= CHECKIN_REMINDER_END_MINUTE) return null
  return minute - CHECKIN_REMINDER_START_MINUTE
}

/**
 * 用户在 18 点这一小时里的固定分钟槽位（0..59）。
 * ⚠️ 必须和 SQL 里的 `MOD(user_id, 60)` 保持一致（services/checkin-reminder.ts）。
 */
export function checkinReminderSlot(userId: number): number {
  const id = Number.isFinite(userId) ? Math.trunc(userId) : 0
  return (
    ((id % CHECKIN_REMINDER_SLOT_COUNT) + CHECKIN_REMINDER_SLOT_COUNT) %
    CHECKIN_REMINDER_SLOT_COUNT
  )
}
