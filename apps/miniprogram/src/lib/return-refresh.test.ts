import { describe, expect, it } from 'vitest'

import { markReturnRefresh, takeReturnRefresh } from './return-refresh'

describe('return-refresh —— 二级页真实变更才标脏', () => {
  it('⭐ 未标脏时返回页不刷新；标脏后只消费一次', () => {
    expect(takeReturnRefresh('notifications')).toBe(false)
    markReturnRefresh('notifications')
    expect(takeReturnRefresh('notifications')).toBe(true)
    expect(takeReturnRefresh('notifications')).toBe(false)
  })
})
