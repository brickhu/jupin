import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 打开搜索二级页的时序：**只有 navigateTo 成功**才通知首页收起分类面板。
 * ⚠️ 这条断掉的方式很隐蔽：点搜索框先关面板再跳，跳失败就只剩空面板；
 *    或者永远不关，返回首页时分类面板还盖在上面。
 */
const navigateTo = vi.fn()
const showToast = vi.fn()

beforeEach(() => {
  navigateTo.mockReset()
  showToast.mockReset()
  vi.stubGlobal('wx', { navigateTo, showToast })
  vi.resetModules()
})

describe('openSearchPage —— 搜索二级页的入口', () => {
  it('⭐ navigateTo 成功后才回调（首页在回调里隐藏分类面板）', async () => {
    const { openSearchPage, ROUTES } = await import('./route')
    let opened = 0
    openSearchPage(() => {
      opened += 1
    })
    expect(navigateTo).toHaveBeenCalledTimes(1)
    const opts = navigateTo.mock.calls[0]![0] as {
      url: string
      success?: () => void
      fail?: () => void
    }
    expect(opts.url).toBe(ROUTES.search.url)
    expect(opened).toBe(0)
    opts.success?.()
    expect(opened).toBe(1)
  })

  it('⭐ 打开失败：回调不触发，明确提示', async () => {
    const { openSearchPage } = await import('./route')
    let opened = 0
    openSearchPage(() => {
      opened += 1
    })
    const opts = navigateTo.mock.calls[0]![0] as { fail?: () => void }
    opts.fail?.()
    expect(opened).toBe(0)
    expect(showToast).toHaveBeenCalledWith({ title: '打开搜索失败', icon: 'none' })
  })
})
