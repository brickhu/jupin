import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { PlayerControllerHost } from './player-controller'
import { VOICE_CONSENT_VERSION } from '../../lib/voice-consent'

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

/** 最小可用的宿主；`openSentenceDetail` / `openBestPage` 这两格由用例自己盯着 */
function makeHost() {
  const openSentenceDetail = vi.fn()
  const openBestPage = vi.fn()
  const requestVoiceConsent = vi.fn()
  const toast = vi.fn()
  const host = {
    setData: vi.fn(),
    player: () => null,
    toast,
    showConfirmFlow: vi.fn(async () => {}),
    applyConfirmResult: vi.fn(),
    openSentenceDetail,
    openBestPage,
    requestVoiceConsent,
  } satisfies PlayerControllerHost
  return { host, openSentenceDetail, openBestPage, toast, requestVoiceConsent }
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

  it('⭐ kind=best ⇒ 交给宿主跳「最佳战绩」页，控制器自己不碰页面栈', () => {
    const { host, openBestPage, toast } = makeHost()
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'best', articleId: 'a1b2c3d4' })
    expect(openBestPage).toHaveBeenCalledTimes(1)
    expect(openBestPage).toHaveBeenCalledWith('a1b2c3d4')
    expect(toast).not.toHaveBeenCalled()
    /** 跳页归页面：控制器不许碰 wx.navigateTo */
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('没有可确认的成绩时点确认 ⇒ 只说一句、不发请求', () => {
    const { host, toast } = makeHost()
    const c = mod.createPlayerController(host)
    void c.confirmCheck()
    expect(toast).toHaveBeenCalledWith('没有可确认的成绩')
  })
})

describe('播放控制器 · 录音采集授权门禁', () => {
  it('没有当前版本同意时先请求宿主展示授权，不直接进入麦克风流程', () => {
    wx.removeStorageSync('jushuo.voiceConsent')
    const requestVoiceConsent = vi.fn()
    const { host } = makeHost()
    host.requestVoiceConsent = requestVoiceConsent
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'state', state: 'recording', articleId: 'a1', payload: { startedAt: 1 } })
    expect(requestVoiceConsent).toHaveBeenCalledTimes(1)
    expect(typeof requestVoiceConsent.mock.calls[0]?.[0]).toBe('function')
  })

  it('已有当前版本同意时不弹授权门（继续原录音流程）', () => {
    wx.setStorageSync('jushuo.voiceConsent', { version: VOICE_CONSENT_VERSION, acceptedAt: 1 })
    const requestVoiceConsent = vi.fn()
    const { host } = makeHost()
    host.requestVoiceConsent = requestVoiceConsent
    const c = mod.createPlayerController(host)
    c.onStateChange({ kind: 'state', state: 'recording', articleId: 'a1', payload: { startedAt: 1 } })
    expect(requestVoiceConsent).not.toHaveBeenCalled()
    wx.removeStorageSync('jushuo.voiceConsent')
  })
})
