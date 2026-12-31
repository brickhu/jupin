import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const read = (p: string): string => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')

const SERVICE = read('./checkin-reminder.ts')
const CRON = read('../routes/cron.ts')
const HEALTH = read('../index.ts')
const ENV = read('../env.ts')
const SCHEMA = read('../db/schema.ts')
const SHELL = read('../../../../tools/cron-sweep.sh')
const CRONTAB = read('../../../../tools/cron-sweep.crontab')
const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle/', import.meta.url))
const MIGRATION = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .map((f) => readFileSync(MIGRATIONS_DIR + f, 'utf-8'))
  .find((sql) => sql.includes('CREATE TABLE `checkin_reminders`'))

/**
 * ⭐ **打卡提醒（prd §7.8.1 线 A）**：18:00–19:00 按用户分时发订阅消息，一人一天一条。
 *   服务端测试守接线与幂等底（真发微信只能在真机 / 线上验证）。
 */
describe('打卡提醒（订阅消息）服务端', () => {
  it('模板 ID / 文案 / 窗口只在 shared 配置，不写死在发送逻辑里', () => {
    expect(SERVICE).toContain('CHECKIN_REMINDER_TEMPLATE_ID')
    expect(SERVICE).toContain('checkinReminderData')
    expect(SERVICE).toContain('checkinReminderData(streakDays, unreadCounts.get(row.id) ?? 0)')
    expect(SERVICE).toContain('streakDays: users.streakDays')
    expect(SERVICE).toContain('lastReadDate: users.lastReadDate')
    expect(SERVICE).toContain('currentStreakDaysOf')
    expect(SERVICE).toContain('countUnreadNotificationsOf(rows.map((row) => row.id))')
    expect(SERVICE).not.toContain('rak1vQqHyFycH9FG6gQCtw1hChw90q03dML_jHE82G8')
    expect(SERVICE).toContain('cgi-bin/message/subscribe/send')
    expect(SERVICE).toContain('page: CHECKIN_REMINDER_PAGE')
  })

  it('窗口由 checkinReminderMinute 判定；不在窗口直接 0，不发', () => {
    expect(SERVICE).toContain('const minute = checkinReminderMinute(now)')
    expect(SERVICE).toContain('if (minute === null) return { sent: 0, failed: 0 }')
  })

  it('只发：账号正常 + 打过卡 + 今天还没打卡 + 18 点前已加入 + 今天没发过', () => {
    expect(SERVICE).toContain("eq(users.status, 'normal')")
    expect(SERVICE).toContain('isNotNull(users.lastReadDate)')
    expect(SERVICE).toContain('ne(users.lastReadDate, day)')
    expect(SERVICE).toContain('lt(users.createdAt, cutoff)')
    expect(SERVICE).toContain('isNull(checkinReminders.userId)')
    expect(SERVICE).toContain('dayStartUtc(day)')
  })

  it('分时：按 user_id % 60 的槽位 <= 当前分钟（18:00 不一次全发）', () => {
    expect(SERVICE).toContain('MOD(${users.id}, ${CHECKIN_REMINDER_SLOT_COUNT}) <= ${minute}')
  })

  it('一人一天一条：先 INSERT IGNORE 抢占 (user_id, day)，只有 affectedRows=1 才发', () => {
    expect(SERVICE).toContain('.insert(checkinReminders)')
    expect(SERVICE).toContain('.ignore()')
    expect(SERVICE).toContain('affected !== 1')
    expect(SCHEMA).toContain("mysqlTable('checkin_reminders'")
    expect(SCHEMA).toContain('primaryKey({ columns: [t.userId, t.day] })')
    expect(MIGRATION, '缺少 checkin_reminders 的迁移').toBeTruthy()
    expect(MIGRATION).toContain('PRIMARY KEY(`user_id`,`day`)')
  })

  it('成功 / 失败都回写状态：失败记原因且当天不重试', () => {
    expect(SERVICE).toContain("status: 'sent'")
    expect(SERVICE).toContain("status: 'failed'")
    expect(SERVICE).toContain('errText(err).slice(0, ERROR_MAX)')
  })

  it('cron 路由：/api/cron/reminders 走同一个 CRON_SECRET 鉴权并调用服务', () => {
    expect(CRON).toContain("path: '/reminders'")
    expect(CRON).toContain('sendCheckinReminders()')
    expect(CRON).toContain('remindersRoute')
    expect(CRON).toContain('security: [{ cronToken: [] }]')
    expect(CRON).toContain('lastRemindAt')
    expect(HEALTH).toContain('lastRemindAt: cronRuntime.lastRemindAt')
    expect(HEALTH).toContain('lastRemindSent: cronRuntime.lastRemindSent')
  })

  it('容器内 crond 每分钟同时调 sweep 与 reminders', () => {
    expect(CRONTAB).toContain('/app/cron-sweep.sh')
    expect(SHELL).toContain('call_cron /api/cron/sweep')
    expect(SHELL).toContain('call_cron /api/cron/reminders')
    expect(SHELL).toContain('CRON_SECRET')
  })

  it('总开关默认开（环境可用 CHECKIN_REMINDER_ENABLED=false 关掉其中一边）', () => {
    expect(ENV).toContain('CHECKIN_REMINDER_ENABLED: boolEnv(true)')
    expect(SERVICE).toContain('if (!env.CHECKIN_REMINDER_ENABLED) return { sent: 0, failed: 0 }')
  })
})
