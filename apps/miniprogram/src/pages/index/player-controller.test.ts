import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { PlayerControllerHost } from './player-controller'

/**
 * ⚠️ 这组用例盯的是**分层**：首页组件只"报意图"，控制器只"转达"，跳页只归页面。
 *    最容易被写坏的一步就是控制器自己 `wx.navigateTo` / 自己拼路径 ——
 *    那样路由常量就不再是唯一来源，页面栈也绕过了 `lib/route`。
 */

/** 控制器模块图里有会摸 wx 的模块（storage / toast），进门前先补一个最小实现 */
const memory = new Map<string, unknown>()
const navigateTo = vi.fn()
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
  showToast: () => {},
  getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
  navigateTo,
})

let mod: typeof import('./player-controller')

beforeAll(async () => {
  mod = await import('./player-controller')
})

/** 最小可用的宿主；`openSentenceDetail` 这一格由用例自己盯着 */
function makeHost() {
  const openSentenceDetail = vi.fn()
  const toast = vi.fn()
  const host = {
    setData: vi.fn(),
    player: () => null,
    toast,
    checked: vi.fn(),
    showCheckSheet: vi.fn(),
    updateCheckSheet: vi.fn(),
    hideCheckSheet: vi.fn(),
    checkDone: vi.fn(),
    openSentenceDetail,
  } satisfies PlayerControllerHost
  return { host, openSentenceDetail, toast }
}

describe('播放控制器 · 句子详情意图转发', () => {
  it('⭐ kind=detail ⇒ 把 articleId 交给宿主，控制器自己不跳页', () => {
    const { host, openSentenceDetail } = makeHost()
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'detail', articleId: 'a1b2c3d4' })
    expect(openSentenceDetail).toHaveBeenCalledTimes(1)
    expect(openSentenceDetail).toHaveBeenCalledWith('a1b2c3d4')
    /** 跳页归页面：控制器不许碰 wx.navigateTo */
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('没有 articleId 的 detail 意图 ⇒ 不转发（不猜是哪一句）', () => {
    const { host, openSentenceDetail } = makeHost()
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'detail' })
    c.onStateChange({ kind: 'detail', articleId: '' })
    expect(openSentenceDetail).not.toHaveBeenCalled()
  })

  it('宿主没实现 openSentenceDetail ⇒ 静默跳过，不抛错', () => {
    const { host } = makeHost()
    delete (host as { openSentenceDetail?: unknown }).openSentenceDetail
    const c = mod.createPlayerController(host)
    expect(() => c.onStateChange({ kind: 'detail', articleId: 'a1' })).not.toThrow()
  })

  it('share 意图不归控制器（页面自己生成卡片并拉起系统分享）', () => {
    const { host, toast, openSentenceDetail } = makeHost()
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'share', articleId: 'a1b2c3d4' })
    /** 分享是页面级动作：控制器既不该 toast，也不该跳页 */
    expect(toast).not.toHaveBeenCalled()
    expect(openSentenceDetail).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
  })
})
