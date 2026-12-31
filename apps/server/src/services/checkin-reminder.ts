/**
 * ⭐⭐ **打卡提醒：订阅消息下发**（prd §7.8.1 线 A）。
 *
 * 规则：
 *   · 只提醒「已经加入（users 有行）/ 曾经打过卡 / 今天还没打卡」且账号正常的用户；
 *   · 北京时间 18:00–18:59 之间发，按 `user_id % 60` 的槽位分时（不是 18:00 全堆一起）；
 *   · 一人一天最多一条：先 `INSERT IGNORE` 抢占 `(user_id, day)`，再调微信；
 *   · 当天 18:00 之后才加入的用户不提醒（否则刚加入就被催打卡）。
 *
 * ⚠️ 订阅消息**一次授权只能发一条**：用户端由 `pages/index` 在每天第一次
 *    「确认 / 更新战绩」按钮的 tap 里调 `wx.requestSubscribeMessage` 攒额度
 *    （见 apps/miniprogram/src/lib/checkin-subscribe.ts）；没有额度 / 拒收会返回
 *    43101 一类错误，这里只记失败、不再重试（同一天不会反复打微信接口）。
 * ⚠️ 容器内 crond 每分钟调 `POST /api/cron/reminders`（tools/cron-sweep.sh）。
 *    minNum=0 时容器缩容到 0 期间 crond 不会跑 —— 到点必须有人唤醒实例
 *    （平台级定时触发器或常驻实例），否则这一分钟会漏；槽位 `<=` 当前分钟
 *    保证窗口内一旦实例起来能把落后的槽位补上。
 * ⚠️ 模板 ID / 文案 / 窗口分钟数全在 shared/checkin-reminder.ts（唯一配置源）。
 */
import { and, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm'

import {
  CHECKIN_REMINDER_PAGE,
  CHECKIN_REMINDER_SLOT_COUNT,
  CHECKIN_REMINDER_START_MINUTE,
  CHECKIN_REMINDER_TEMPLATE_ID,
  checkinReminderData,
  checkinReminderMinute,
  currentStreakDaysOf,
  dayStartUtc,
  today,
} from '@jushuo/shared'

import { db } from '../db'
import { checkinReminders, users } from '../db/schema'
import { env } from '../env'
import { countUnreadNotificationsOf } from './notifications'
import { callWxApi, errText, type WxError } from './wx-access-token'

const SUBSCRIBE_SEND_API = 'https://api.weixin.qq.com/cgi-bin/message/subscribe/send'
/** 一分钟最多处理多少条（顺序发；超出的下一分钟会按槽位 `<=` 自动补上） */
const BATCH = 60
const ERROR_MAX = 255

export interface CheckinReminderSweepResult {
  sent: number
  failed: number
}

/**
 * 扫一次并发送到点的提醒。由 `/api/cron/reminders` 每分钟调用。
 * ⚠️ 失败只影响当前用户（记 failed 继续下一个），不会让整轮中断。
 */
export async function sendCheckinReminders(
  now: Date = new Date(),
): Promise<CheckinReminderSweepResult> {
  if (!env.CHECKIN_REMINDER_ENABLED) return { sent: 0, failed: 0 }
  const minute = checkinReminderMinute(now)
  if (minute === null) return { sent: 0, failed: 0 }

  const day = today(now)
  /** 今天 18:00 之前已经加入的用户才提醒（今天 18 点后新加入的留到明天） */
  const cutoff = new Date(
    dayStartUtc(day).getTime() + CHECKIN_REMINDER_START_MINUTE * 60_000,
  )

  const rows = await db
    .select({
      id: users.id,
      openid: users.openid,
      streakDays: users.streakDays,
      lastReadDate: users.lastReadDate,
    })
    .from(users)
    .leftJoin(
      checkinReminders,
      and(eq(checkinReminders.userId, users.id), eq(checkinReminders.day, day)),
    )
    .where(
      and(
        eq(users.status, 'normal'),
        /** 从没打过卡的人没有订阅额度（授权入口只出现在成绩确认按钮上），不浪费接口调用 */
        isNotNull(users.lastReadDate),
        /** 今天已经打过卡 ⇒ 不提醒 */
        ne(users.lastReadDate, day),
        lt(users.createdAt, cutoff),
        /** 今天已经发过（含发送中 / 失败）⇒ 跳过 */
        isNull(checkinReminders.userId),
        /** 分时：18:00 这一小时里的第 minute 分钟起，所有槽位 <= minute 的用户到点 */
        sql`MOD(${users.id}, ${CHECKIN_REMINDER_SLOT_COUNT}) <= ${minute}`,
      ),
    )
    .orderBy(users.id)
    .limit(BATCH)

  let sent = 0
  let failed = 0
  /** ⭐ 收件人的未读通知数（只数未读且目录认识的 kind）—— 决定 thing3 是「你有 N 条新通知」还是固定文案 */
  const unreadCounts = await countUnreadNotificationsOf(rows.map((row) => row.id))
  for (const row of rows) {
    /**
     * ⚠️ `users.streak_days` 断档后要等下次朗读才归 1；提醒发给「今天还没读」的人，
     *    必须按 lastReadDate 现算当前仍然成立的连战天数（断档超过一天 = 0），
     *    否则断档前的旧值会被当成「已打卡天数」反复发出（用户 2026-12-31 收到固定 24）。
     */
    const streakDays = currentStreakDaysOf(
      { streakDays: row.streakDays, lastReadDate: row.lastReadDate },
      day,
    )
    /**
     * 先抢占 (user_id, day)：唯一键保证同一用户同一天只有一次发送机会。
     * affectedRows !== 1 = 已经有人抢过（cron 重入 / 人工触发）⇒ 跳过。
     */
    const claimed = await db
      .insert(checkinReminders)
      .ignore()
      .values({ userId: row.id, day })
    const affected = Number(
      (claimed as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0,
    )
    if (affected !== 1) continue

    try {
      await callWxApi<WxError>(SUBSCRIBE_SEND_API, {
        touser: row.openid,
        template_id: CHECKIN_REMINDER_TEMPLATE_ID,
        page: CHECKIN_REMINDER_PAGE,
        lang: 'zh_CN',
        data: checkinReminderData(streakDays, unreadCounts.get(row.id) ?? 0),
      })
      await db
        .update(checkinReminders)
        .set({ status: 'sent', error: null, sentAt: new Date() })
        .where(and(eq(checkinReminders.userId, row.id), eq(checkinReminders.day, day)))
      sent += 1
    } catch (err) {
      await db
        .update(checkinReminders)
        .set({ status: 'failed', error: errText(err).slice(0, ERROR_MAX) })
        .where(and(eq(checkinReminders.userId, row.id), eq(checkinReminders.day, day)))
      failed += 1
    }
  }
  return { sent, failed }
}
