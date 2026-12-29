import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, unknown>()
vi.stubGlobal('wx', {
  getStorageSync: (k: string) => storage.get(k) ?? '',
  setStorageSync: (k: string, v: unknown) => storage.set(k, v),
  removeStorageSync: (k: string) => storage.delete(k),
  getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
})

let scope: typeof import('./env-scope')

beforeEach(async () => {
  storage.clear()
  vi.resetModules()
  scope = await import('./env-scope')
})

describe('运行环境切换缓存隔离', () => {
  it('首次运行（旧版本没有环境标记）会清空旧缓存并写入当前环境', () => {
    storage.set('token', 'dev-token')
    storage.set('me_state_v3', { userInfo: { id: 7 } })
    storage.set('jushuo.item.part.v1', { '7:abc': { r: { bestScore: 90 } } })
    storage.set('jushuo.participate.v1.abc', { audioPath: '/tmp/a' })
    expect(scope.envScopeChanged('prod')).toBe(true)
    scope.resetStorageForEnv('prod')
    expect(storage.get('token')).toBeUndefined()
    expect(storage.get('me_state_v3')).toBeUndefined()
    expect(storage.get('jushuo.item.part.v1')).toBeUndefined()
    expect(storage.get('jushuo.participate.v1.abc')).toBeUndefined()
    expect(storage.get('jushuo.runtimeEnv.v1')).toBe('prod')
  })

  it('同一环境不会重复清理；从 dev 切到 prod 会清一次', () => {
    scope.resetStorageForEnv('dev')
    storage.set('token', 'dev-token')
    expect(scope.envScopeChanged('dev')).toBe(false)
    expect(scope.envScopeChanged('prod')).toBe(true)
    scope.resetStorageForEnv('prod')
    expect(storage.get('token')).toBeUndefined()
    expect(storage.get('jushuo.runtimeEnv.v1')).toBe('prod')
    expect(scope.envScopeChanged('prod')).toBe(false)
  })

  it('切换 local → dev 也清理（本地 API 与云端身份/缓存不可混用）', () => {
    scope.resetStorageForEnv('local')
    storage.set('me_state_v3', { userInfo: { id: 1 } })
    expect(scope.envScopeChanged('dev')).toBe(true)
    scope.resetStorageForEnv('dev')
    expect(storage.has('me_state_v3')).toBe(false)
  })

  it('app.onLaunch 在 hydrate 之前接入环境切换清理，并清内存缓存', () => {
    const app = readFileSync(new URL('../../app.ts', import.meta.url), 'utf-8')
    expect(app).toContain('if (envScopeChanged(ENV))')
    expect(app).toContain('resetStorageForEnv(ENV)')
    expect(app).toContain('clearAllItemCache()')
    expect(app).toContain('clearDictCache()')
    expect(app).toContain('clearCoverCache()')
    expect(app.indexOf('if (envScopeChanged(ENV))')).toBeLessThan(app.indexOf('\n    hydrate()\n'))
  })
})
