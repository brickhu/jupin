import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 浮层登记的计数必须**成对**：多记一次说明某个组件漏了 hidden / 重复 shown。
 * ⚠️ 关掉浮层**不恢复原声**（用户 2026-12-05 定）：这里只断言"盖上来时暂停"，
 *    `overlayHidden()` 不碰播放 —— 恢复只能由用户点句子空白处。
 */
vi.mock('./player', () => {
  const calls: string[] = []
  return {
    calls,
    pause: () => calls.push('pause'),
  }
})

describe('overlay-pause —— 全局浮层计数', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('显示/隐藏成对：计数回到 0；显示时暂停、隐藏时不动播放', async () => {
    const mod = await import('./overlay-pause')
    const player = (await import('./player')) as unknown as { calls: string[] }
    player.calls.length = 0

    mod.overlayShown()
    expect(mod.overlayCount()).toBe(1)
    expect(player.calls).toEqual(['pause'])

    mod.overlayHidden()
    expect(mod.overlayCount()).toBe(0)
    /** ⚠️ 隐藏不能有第二个调用 —— 自动恢复已被彻底删掉 */
    expect(player.calls).toEqual(['pause'])
  })

  it('多扣一次不会把计数扣成负数', async () => {
    const mod = await import('./overlay-pause')
    mod.overlayHidden()
    expect(mod.overlayCount()).toBe(0)
  })

  it('两层浮层嵌套：每次 shown 都确保暂停，hidden 只减计数', async () => {
    const mod = await import('./overlay-pause')
    const player = (await import('./player')) as unknown as { calls: string[] }
    player.calls.length = 0

    mod.overlayShown()
    mod.overlayShown()
    expect(mod.overlayCount()).toBe(2)
    expect(player.calls).toEqual(['pause', 'pause'])

    mod.overlayHidden()
    expect(player.calls).toEqual(['pause', 'pause'])
    mod.overlayHidden()
    expect(mod.overlayCount()).toBe(0)
    expect(player.calls).toEqual(['pause', 'pause'])
  })
})
