import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * 权限层要省掉每次点击的 wx.getSetting：
 *   · granted 之后进程内缓存；页面 onShow 才 reset
 *   · denied 不缓存，但一次 ensure 只查一次，直接去设置引导
 */

function stubWx(auth: boolean | undefined, authorizeOk = true) {
  const wx = {
    getSetting: vi.fn((opts: { success?: (r: { authSetting: Record<string, boolean | undefined> }) => void }) => {
      opts.success?.({ authSetting: typeof auth === 'undefined' ? {} : { 'scope.record': auth } })
    }),
    authorize: vi.fn((opts: { success?: () => void; fail?: () => void }) => {
      if (authorizeOk) opts.success?.()
      else opts.fail?.()
    }),
    showModal: vi.fn(),
    openSetting: vi.fn(),
  }
  vi.stubGlobal('wx', wx)
  return wx
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('麦克风权限缓存', () => {
  it('已授权：第二次点击不再 wx.getSetting', async () => {
    const wx = stubWx(true)
    const { ensureMicPermission } = await import('./mic')
    expect(await ensureMicPermission()).toBe(true)
    expect(await ensureMicPermission()).toBe(true)
    expect(wx.getSetting).toHaveBeenCalledTimes(1)
    expect(wx.authorize).not.toHaveBeenCalled()
  })

  it('明确拒绝：一次 ensure 只查一次 getSetting，直接引导设置', async () => {
    const wx = stubWx(false)
    const { ensureMicPermission } = await import('./mic')
    expect(await ensureMicPermission()).toBe(false)
    expect(wx.getSetting).toHaveBeenCalledTimes(1)
    expect(wx.showModal).toHaveBeenCalledTimes(1)
    expect(wx.authorize).not.toHaveBeenCalled()
  })

  it('未询问：授权成功后缓存；不会再弹框', async () => {
    const wx = stubWx(undefined, true)
    const { ensureMicPermission } = await import('./mic')
    expect(await ensureMicPermission()).toBe(true)
    expect(await ensureMicPermission()).toBe(true)
    expect(wx.getSetting).toHaveBeenCalledTimes(1)
    expect(wx.authorize).toHaveBeenCalledTimes(1)
  })

  it('授权弹框被拒：不重复查 getSetting，直接引导设置', async () => {
    const wx = stubWx(undefined, false)
    const { ensureMicPermission } = await import('./mic')
    expect(await ensureMicPermission()).toBe(false)
    expect(wx.getSetting).toHaveBeenCalledTimes(1)
    expect(wx.authorize).toHaveBeenCalledTimes(1)
    expect(wx.showModal).toHaveBeenCalledTimes(1)
  })

  it('reset 后重新 getSetting（从设置返回 / onShow）', async () => {
    const wx = stubWx(true)
    const { ensureMicPermission, resetMicPermissionCache } = await import('./mic')
    expect(await ensureMicPermission()).toBe(true)
    resetMicPermissionCache()
    expect(await ensureMicPermission()).toBe(true)
    expect(wx.getSetting).toHaveBeenCalledTimes(2)
  })
})
