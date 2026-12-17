import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const memory = new Map<string, unknown>()
const nav: string[] = []

vi.stubGlobal('getCurrentPages', () => [{ route: 'pages/index/index' }])
vi.stubGlobal('wx', {
  setStorageSync: (k: string, v: unknown) => memory.set(k, v),
  getStorageSync: (k: string) => memory.get(k) ?? '',
  removeStorageSync: (k: string) => memory.delete(k),
  redirectTo: (o: { url: string }) => nav.push('redirect:' + o.url),
  reLaunch: (o: { url: string }) => nav.push('reLaunch:' + o.url),
})

vi.mock('./api/client', () => ({
  fetchMe: () => Promise.reject(new Error('unexpected fetch')),
  setNotRegisteredHandler: () => {},
  ApiError: class ApiError extends Error {
    constructor(message: string, readonly code?: string) {
      super(message)
      this.name = 'ApiError'
    }
  },
}))

let store: typeof import('./store')
let entry: typeof import('./profile-entry')

beforeAll(async () => {
  store = await import('./store')
  entry = await import('./profile-entry')
})

const hosts: object[] = []
function newHost(): object {
  const host = {}
  hosts.push(host)
  return host
}

beforeEach(() => {
  nav.length = 0
  store.reset()
})

afterEach(() => {
  for (const host of hosts) entry.stopProfileEntryGuard(host)
  hosts.length = 0
})

describe('profileEntryTarget —— 入口互斥的纯决策', () => {
  it('已加入打开 join → edit；未加入打开 edit → join', () => {
    expect(entry.profileEntryTarget('join', 'ready', true)).toBe('edit')
    expect(entry.profileEntryTarget('edit', 'ready', false)).toBe('join')
  })

  it('已经在正确入口 → 不跳', () => {
    expect(entry.profileEntryTarget('join', 'ready', false)).toBeNull()
    expect(entry.profileEntryTarget('edit', 'ready', true)).toBeNull()
  })

  it('身份未明确（pending / unknown）→ 绝不跳', () => {
    for (const page of ['join', 'edit'] as const) {
      for (const session of ['pending', 'unknown'] as const) {
        expect(entry.profileEntryTarget(page, session, true)).toBeNull()
        expect(entry.profileEntryTarget(page, session, false)).toBeNull()
      }
    }
  })
})

describe('syncProfileEntryGuard —— 入口页面守卫', () => {
  it('已加入打开加入页 → redirectTo 修改资料页', async () => {
    store.applyProfile({ id: 7, nickname: '小句' } as never)
    entry.syncProfileEntryGuard(newHost(), 'join')
    await vi.waitFor(() => {
      expect(nav).toEqual(['redirect:/pages/me/edit-user/edit-user'])
    })
  })

  it('未加入打开修改资料页 → redirectTo 加入页', async () => {
    store.clearIdentity()
    entry.syncProfileEntryGuard(newHost(), 'edit')
    await vi.waitFor(() => {
      expect(nav).toEqual(['redirect:/pages/join/join'])
    })
  })

  it('pending 时等 session 变 ready 再判断', async () => {
    expect(store.getState().session).toBe('pending')
    entry.syncProfileEntryGuard(newHost(), 'edit')
    expect(nav).toEqual([])
    store.clearIdentity()
    await vi.waitFor(() => {
      expect(nav).toEqual(['redirect:/pages/join/join'])
    })
  })

  it('未加入的加入页在注册成功（userInfo 变非空）后不跳修改资料页', async () => {
    store.clearIdentity()
    entry.syncProfileEntryGuard(newHost(), 'join')
    expect(nav).toEqual([])

    store.applyProfile({ id: 7, nickname: '新成员' } as never)
    await Promise.resolve()
    expect(nav).toEqual([])
  })

  it('已经确定身份后不重复跳转；onUnload 的 stop 会退订', async () => {
    const host = newHost()
    store.applyProfile({ id: 7, nickname: '小句' } as never)
    entry.syncProfileEntryGuard(host, 'join')
    await vi.waitFor(() => {
      expect(nav).toEqual(['redirect:/pages/me/edit-user/edit-user'])
    })
    entry.syncProfileEntryGuard(host, 'join')
    await Promise.resolve()
    expect(nav).toEqual(['redirect:/pages/me/edit-user/edit-user'])

    entry.stopProfileEntryGuard(host)
    store.clearIdentity()
    await Promise.resolve()
    expect(nav).toEqual(['redirect:/pages/me/edit-user/edit-user'])
  })
})

describe('两个页面都接上入口守卫', () => {
  const DIR = fileURLToPath(new URL('./', import.meta.url))
  it.each([
    ['../pages/join/join.ts', 'join'],
    ['../pages/me/edit-user/edit-user.ts', 'edit'],
  ] as const)('%s：onLoad / onShow 同步守卫，onUnload 退订', (rel, page) => {
    const src = readFileSync(DIR + rel, 'utf8')
    expect(src).toContain(`syncProfileEntryGuard(this, '${page}')`)
    expect(src).toContain('stopProfileEntryGuard(this)')
    expect(src).toContain('onShow()')
    expect(src).toContain('onUnload()')
  })
})
