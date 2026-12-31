import { describe, expect, it } from 'vitest'

import {
  CHECKIN_REMINDER_ACTIVITY,
  CHECKIN_REMINDER_NO_NOTICE,
  CHECKIN_REMINDER_PAGE,
  CHECKIN_REMINDER_TEMPLATE_ID,
  checkinReminderData,
  checkinReminderMinute,
  checkinReminderSlot,
} from './checkin-reminder'

describe('打卡提醒（订阅消息）的共享配置', () => {
  it('模板 ID / 落地页 / 固定文案与微信模板一致', () => {
    expect(CHECKIN_REMINDER_TEMPLATE_ID).toBe('rak1vQqHyFycH9FG6gQCtw1hChw90q03dML_jHE82G8')
    expect(CHECKIN_REMINDER_PAGE).toBe('pages/index/index')
    expect(CHECKIN_REMINDER_ACTIVITY).toBe('金句跟读，每日挑战')
    expect(CHECKIN_REMINDER_NO_NOTICE).toBe('好英语的起点就是开口说')
  })

  it('thing 字段不超过微信的 20 字上限（含动态未读数的大数场景）', () => {
    expect([...CHECKIN_REMINDER_ACTIVITY].length).toBeLessThanOrEqual(20)
    expect([...CHECKIN_REMINDER_NO_NOTICE].length).toBeLessThanOrEqual(20)
    expect([...checkinReminderData(7, 2_147_483_647).thing3.value].length).toBeLessThanOrEqual(20)
  })

  it('data：thing1 固定、number2 = 连战天数、thing3 无未读时用固定文案', () => {
    expect(checkinReminderData(7)).toEqual({
      thing1: { value: '金句跟读，每日挑战' },
      number2: { value: '7' },
      thing3: { value: '好英语的起点就是开口说' },
    })
    expect(checkinReminderData(7, 0).thing3.value).toBe('好英语的起点就是开口说')
    expect(checkinReminderData(7, -2).thing3.value).toBe('好英语的起点就是开口说')
    expect(checkinReminderData(7, Number.NaN).thing3.value).toBe('好英语的起点就是开口说')
    expect(checkinReminderData(0).number2.value).toBe('0')
    expect(checkinReminderData(-3).number2.value).toBe('0')
    expect(checkinReminderData(3.9).number2.value).toBe('3')
    expect(checkinReminderData(Number.NaN).number2.value).toBe('0')
  })

  it('thing3：有未读通知时显示「你有 N 条新通知」', () => {
    expect(checkinReminderData(7, 3).thing3.value).toBe('你有 3 条新通知')
    expect(checkinReminderData(7, 1.9).thing3.value).toBe('你有 1 条新通知')
    expect(checkinReminderData(7, 12).number2.value).toBe('7')
  })

  it('下发窗口按北京时间 18:00–18:59（UTC 容器里也按 +8 切）', () => {
    /** 北京时间 17:59 = UTC 09:59 */
    expect(checkinReminderMinute(new Date('2026-12-29T09:59:00Z'))).toBeNull()
    /** 北京时间 18:00 = UTC 10:00 */
    expect(checkinReminderMinute(new Date('2026-12-29T10:00:00Z'))).toBe(0)
    expect(checkinReminderMinute(new Date('2026-12-29T10:30:00Z'))).toBe(30)
    expect(checkinReminderMinute(new Date('2026-12-29T10:59:59Z'))).toBe(59)
    /** 北京时间 19:00 = UTC 11:00 */
    expect(checkinReminderMinute(new Date('2026-12-29T11:00:00Z'))).toBeNull()
  })

  it('槽位按 user_id 均匀分散到 0..59，且同一用户稳定', () => {
    const got = Array.from({ length: 60 }, (_, i) => checkinReminderSlot(i + 1))
    expect(new Set(got).size).toBe(60)
    expect(checkinReminderSlot(61)).toBe(checkinReminderSlot(1))
    expect(checkinReminderSlot(0)).toBe(0)
    expect(checkinReminderSlot(-1)).toBe(59)
  })
})
