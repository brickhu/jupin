import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CHECKIN_REMINDER_TEMPLATE_ID } from '@jushuo/shared'

const memory = new Map<string, unknown>()
const calls: { tmplIds: string[]; success?: () => void; fail?: () => void; complete?: () => void }[] = []
let mode: 'success' | 'fail' | 'throw' = 'success'

vi.stubGlobal('wx', {
  getStorageSync: (k: string) => memory.get(k) ?? '',
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  requestSubscribeMessage: (o: {
    tmplIds: string[]
    success?: () => void
    fail?: () => void
    complete?: () => void
  }) => {
    calls.push(o)
    if (mode === 'throw') throw new Error('不支持')
    if (mode === 'fail') o.fail?.()
    else o.success?.()
    o.complete?.()
  },
})

let mod: typeof import('./checkin-subscribe')

beforeEach(async () => {
  memory.clear()
  calls.length = 0
  mode = 'success'
  vi.resetModules()
  mod = await import('./checkin-subscribe')
})

describe('打卡提醒订阅授权（每天第一次确认时问一次）', () => {
  it('模板 ID 用 shared 常量；一天只请求一次，换一天还可再问', async () => {
    expect(mod.shouldAskCheckinSubscribe('2026-12-29')).toBe(true)
    await mod.requestCheckinSubscribe()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.tmplIds).toEqual([CHECKIN_REMINDER_TEMPLATE_ID])
    expect(calls[0]?.tmplIds).toEqual(['rak1vQqHyFycH9FG6gQCtw1hChw90q03dML_jHE82G8'])

    await mod.requestCheckinSubscribe()
    expect(calls).toHaveLength(1)
    // 用远期日期表达“另一天”，不能写死成执行测试的次日（跨天后会自相矛盾）
    expect(mod.shouldAskCheckinSubscribe('2099-01-01')).toBe(true)
  })

  it('⭐ 接口失败不 reject、也不记今天已问过（下一次确认可重试）', async () => {
    mode = 'fail'
    await expect(mod.requestCheckinSubscribe()).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(mod.shouldAskCheckinSubscribe()).toBe(true)
    await mod.requestCheckinSubscribe()
    expect(calls).toHaveLength(2)

    mode = 'throw'
    vi.resetModules()
    memory.clear()
    mod = await import('./checkin-subscribe')
    await expect(mod.requestCheckinSubscribe()).resolves.toBeUndefined()
    expect(mod.shouldAskCheckinSubscribe()).toBe(true)
  })

  it('成功完成授权选择后才记今天已问过（同意 / 拒绝都算问过）', async () => {
    mode = 'success'
    await expect(mod.requestCheckinSubscribe()).resolves.toBeUndefined()
    expect(mod.shouldAskCheckinSubscribe()).toBe(false)
  })

  it('同一时刻连点只弹一次（复用 in-flight Promise）', async () => {
    let release: (() => void) | null = null
    vi.stubGlobal('wx', {
      getStorageSync: (k: string) => memory.get(k) ?? '',
      setStorageSync: (k: string, v: unknown) => memory.set(k, v),
      requestSubscribeMessage: (o: {
        tmplIds: string[]
        success?: () => void
        complete?: () => void
      }) => {
        calls.push(o)
        release = () => {
          o.success?.()
          o.complete?.()
        }
      },
    })
    const a = mod.requestCheckinSubscribe()
    const b = mod.requestCheckinSubscribe()
    expect(calls).toHaveLength(1)
    expect(a).toBe(b)
    release!()
    await a
  })
})
