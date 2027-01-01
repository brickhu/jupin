import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  ensureAuthed: vi.fn(),
  isAuthed: vi.fn(),
  showToast: vi.fn(),
}))

vi.mock('./auth', () => ({
  AUTH_RETRY_HINT: '没连上服务器，检查网络后再点一次',
  ensureAuthed: mocks.ensureAuthed,
  isAuthed: mocks.isAuthed,
}))

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

beforeEach(() => {
  vi.resetModules()
  mocks.ensureAuthed.mockReset()
  mocks.isAuthed.mockReset()
  mocks.showToast.mockReset()
  vi.stubGlobal('wx', { showToast: mocks.showToast })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('listen-auth · 公开用户录音的收听门禁', () => {
  it('已加入（本地快照）：直接放行，零弹窗', async () => {
    mocks.isAuthed.mockReturnValue(true)
    mocks.ensureAuthed.mockResolvedValue('joined')
    const mod = await import('./listen-auth')
    expect(mod.isListenAuthed()).toBe(true)
    await expect(mod.ensureCanListen()).resolves.toBe(true)
    expect(mocks.showToast).not.toHaveBeenCalled()
  })

  it('未加入：使用收听专用面板文案（需要加入后才能收听 / 确认加入）', async () => {
    mocks.isAuthed.mockReturnValue(false)
    mocks.ensureAuthed.mockResolvedValue('not-joined')
    const mod = await import('./listen-auth')
    await expect(mod.ensureCanListen()).resolves.toBe(false)
    expect(mocks.ensureAuthed).toHaveBeenCalledWith({
      prompt: {
        title: '需要加入后才能收听',
        content: '加入句拼后才能收听其他用户的录音',
        confirmText: '确认加入',
      },
    })
    expect(mocks.showToast).not.toHaveBeenCalled()
  })

  it('网络问不到身份：提示重试、不跳页，返回 false', async () => {
    mocks.isAuthed.mockReturnValue(false)
    mocks.ensureAuthed.mockResolvedValue('unknown')
    const mod = await import('./listen-auth')
    await expect(mod.ensureCanListen()).resolves.toBe(false)
    expect(mocks.showToast).toHaveBeenCalledWith({
      title: '没连上服务器，检查网络后再点一次',
      icon: 'none',
    })
  })

  it('并发点击共用同一个加入面板结果，避免叠多个 modal', async () => {
    mocks.isAuthed.mockReturnValue(false)
    const gate = deferred<'joined'>()
    mocks.ensureAuthed.mockReturnValue(gate.promise)
    const mod = await import('./listen-auth')
    const a = mod.ensureCanListen()
    const b = mod.ensureCanListen()
    expect(mocks.ensureAuthed).toHaveBeenCalledTimes(1)
    gate.resolve('joined')
    await expect(Promise.all([a, b])).resolves.toEqual([true, true])
  })
})
