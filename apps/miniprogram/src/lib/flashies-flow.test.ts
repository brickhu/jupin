import { describe, expect, it, vi } from 'vitest'
import { FLASHIES_READY_TIMEOUT_MS, waitForFlashies } from './flashies-flow'

/**
 * 分包异步化：flashies-three 在 `subpackages/flashies` 里，页面首帧只有占位 view。
 * `waitForFlashies` 必须等真组件实例（带 show/translate/hide）就绪后才返回，
 * 超时 / 流程被中断则返回 null（调用方按 failed 收口，不能挂住确认 Promise）。
 */

const okHandle = { show: () => true, translate: () => true, hide: () => true }

function hostWith(steps: unknown[]) {
  let i = 0
  const selectComponent = vi.fn(() => steps[Math.min(i++, steps.length - 1)])
  return { host: { selectComponent }, selectComponent }
}

describe('waitForFlashies（分包组件就绪等待）', () => {
  it('⭐ 首帧占位（selectComponent = null / 非组件 / 缺方法）时继续轮询，直到拿到真组件实例', async () => {
    const { host, selectComponent } = hostWith([null, {}, { show: () => true }, okHandle])
    const got = await waitForFlashies(host, { intervalMs: 1, timeoutMs: 500 })
    expect(got).toBe(okHandle)
    expect(selectComponent.mock.calls.length).toBe(4)
  })

  it('⭐ 立刻就有实例时第一次就返回（不空转）', async () => {
    const { host, selectComponent } = hostWith([okHandle])
    expect(await waitForFlashies(host, { intervalMs: 1, timeoutMs: 500 })).toBe(okHandle)
    expect(selectComponent).toHaveBeenCalledTimes(1)
  })

  it('⭐ 超时返回 null（调用方按 failed 收口，不挂住确认 Promise）', async () => {
    const { host } = hostWith([null])
    const t0 = Date.now()
    expect(await waitForFlashies(host, { intervalMs: 2, timeoutMs: 25 })).toBeNull()
    expect(Date.now() - t0).toBeGreaterThanOrEqual(15)
  })

  it('⭐ 等待期间流程被中断（alive=false）立刻返回 null，不等满超时', async () => {
    let alive = true
    let n = 0
    const host = {
      selectComponent: () => {
        n += 1
        if (n >= 2) alive = false
        return null
      },
    }
    const t0 = Date.now()
    expect(await waitForFlashies(host, { intervalMs: 5, timeoutMs: 3000, alive: () => alive })).toBeNull()
    expect(Date.now() - t0).toBeLessThan(500)
    expect(n).toBeLessThan(5)
  })

  it('默认超时留够分包下载时间（≥ 1s）', () => {
    expect(FLASHIES_READY_TIMEOUT_MS).toBeGreaterThanOrEqual(1000)
  })
})
