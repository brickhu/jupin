import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 浮层登记的计数必须**成对**：多记一次就会"关掉面板后还一直暂停"，
 * 少记一次就是"面板开着却在放声音"（用户面板漏过那次）。
 */
vi.mock('./player', () => {
  const calls: string[] = []
  return {
    calls,
    enterOverlay: () => calls.push('enter'),
    leaveOverlay: () => calls.push('leave'),
  }
})

describe('overlay-pause —— 全局浮层计数', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('显示/隐藏成对：计数回到 0，且 enter/leave 各一次', async () => {
    const mod = await import('./overlay-pause')
    const player = (await import('./player')) as unknown as { calls: string[] }
    player.calls.length = 0

    mod.overlayShown()
    expect(mod.overlayCount()).toBe(1)
    mod.overlayHidden()
    expect(mod.overlayCount()).toBe(0)
    expect(player.calls).toEqual(['enter', 'leave'])
  })

  it('多扣一次不会把计数扣成负数（否则会错误地提前恢复）', async () => {
    const mod = await import('./overlay-pause')
    mod.overlayHidden()
    expect(mod.overlayCount()).toBe(0)
  })

  it('两层浮层嵌套：只在最后一层关掉时才 leave', async () => {
    const mod = await import('./overlay-pause')
    const player = (await import('./player')) as unknown as { calls: string[] }
    player.calls.length = 0

    mod.overlayShown()
    mod.overlayShown()
    expect(mod.overlayCount()).toBe(2)
    mod.overlayHidden()
    expect(player.calls).toEqual(['enter', 'enter', 'leave'])
    mod.overlayHidden()
    expect(player.calls).toEqual(['enter', 'enter', 'leave', 'leave'])
  })
})
