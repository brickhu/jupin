import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../config', () => ({ CLOUD_ENV_ID: 'env-test' }))
vi.mock('../../lib/api/client', () => ({
  getUserId: () => 1,
  register: vi.fn(),
  saveProfile: vi.fn(),
}))
vi.mock('../../lib/cloud-file', () => ({ resolveCloudFileUrl: vi.fn(async () => '') }))
vi.mock('../../lib/join', () => ({ refreshMe: vi.fn(async () => 'joined') }))
vi.mock('../../lib/auth', () => ({ requireIdentity: vi.fn(async () => undefined) }))
vi.mock('../../lib/app-routes', () => ({ ROUTES: { voiceAgreement: { url: '/pages/legal/voice' } } }))
vi.mock('../../lib/voice-consent', () => ({ markVoiceConsent: vi.fn() }))
vi.mock('../../lib/store', () => ({
  getState: () => ({ userInfo: null }),
  applyProfile: vi.fn(),
  applyProfilePatch: vi.fn(),
}))
vi.mock('../../lib/time', () => ({ joinedAtText: () => '' }))

type Cfg = {
  properties: Record<string, { value?: unknown }>
  data: Record<string, unknown>
  observers: Record<string, Function>
  methods: Record<string, Function>
  lifetimes?: Record<string, Function>
}
let cfg: Cfg | null = null

function mount(props: Record<string, unknown> = {}): Record<string, any> {
  const def = cfg as Cfg
  const data: Record<string, any> = JSON.parse(JSON.stringify(def.data ?? {}))
  for (const [k, p] of Object.entries(def.properties ?? {})) data[k] = p.value
  Object.assign(data, props)
  const inst: Record<string, any> = { data }
  inst.setData = (patch: Record<string, unknown>) => {
    const changed = new Set<string>()
    for (const [k, v] of Object.entries(patch)) {
      if (data[k] !== v) changed.add(k)
      data[k] = v
    }
    for (const [keys, fn] of Object.entries(def.observers ?? {})) {
      const watched = keys.split(',').map((s) => s.trim())
      if (watched.some((k) => changed.has(k))) (fn as Function).call(inst)
    }
  }
  inst.triggerEvent = vi.fn()
  for (const [name, fn] of Object.entries(def.methods ?? {})) inst[name] = (fn as Function).bind(inst)
  for (const [name, fn] of Object.entries(def.lifetimes ?? {})) inst[name] = (fn as Function).bind(inst)
  return inst
}

beforeEach(() => {
  cfg = null
  vi.stubGlobal('Component', (c: Cfg) => {
    cfg = c
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('profile-form · 加入按钮可点状态实时重算', () => {
  it('⭐ 填昵称 + 勾选协议后 canSubmit 变为 true（不依赖 setData 回调）', async () => {
    await import('./profile-form')
    const inst = mount({ registerMode: true, autoFocus: false })
    inst.attached()
    expect(inst.data.canSubmit).toBe(false)

    inst.onNickname({ detail: { value: '小明' } })
    expect(inst.data.nickname).toBe('小明')
    /** 还没勾协议 → 仍禁用 */
    expect(inst.data.canSubmit).toBe(false)

    inst.onAgreeChange({ detail: { checked: true } })
    expect(inst.data.agreed).toBe(true)
    expect(inst.data.canSubmit).toBe(true)
  })

  it('协议勾选后取消 → 按钮重新禁用；昵称清空 / 超长也禁用；改回有效值恢复可点', async () => {
    await import('./profile-form')
    const inst = mount({ registerMode: true, autoFocus: false })
    inst.attached()
    inst.onNickname({ detail: { value: '小明' } })
    inst.onAgreeChange({ detail: { checked: true } })
    expect(inst.data.canSubmit).toBe(true)

    inst.onAgreeChange({ detail: { checked: false } })
    expect(inst.data.canSubmit).toBe(false)
    inst.onAgreeChange({ detail: { checked: true } })
    expect(inst.data.canSubmit).toBe(true)

    inst.onNickname({ detail: { value: '一二三四五六七八九十一' } })
    expect(inst.data.canSubmit).toBe(false)
    inst.onNickname({ detail: { value: '小明' } })
    expect(inst.data.canSubmit).toBe(true)
  })

  it('昵称通过 blur 兜底写入也能让按钮变可点', async () => {
    await import('./profile-form')
    const inst = mount({ registerMode: true, autoFocus: false })
    inst.attached()
    inst.onAgreeChange({ detail: { checked: true } })
    expect(inst.data.canSubmit).toBe(false)
    inst.onNicknameBlur({ detail: { value: '小明' } })
    expect(inst.data.nickname).toBe('小明')
    expect(inst.data.canSubmit).toBe(true)
  })

  it('修改资料页：没有改动 / 改回原值仍禁用，有有效改动才可保存', async () => {
    await import('./profile-form')
    const inst = mount({ registerMode: false, showBio: true, autoFocus: false })
    inst.attached()
    /** 模拟有历史资料 */
    inst.data.initialProfile = { nickname: '旧名', genderIndex: 0, age: null, bio: '' }
    inst.setData({ nickname: '旧名' })
    expect(inst.data.canSubmit).toBe(false)

    inst.onNickname({ detail: { value: '新名' } })
    expect(inst.data.canSubmit).toBe(true)
    inst.onNickname({ detail: { value: '旧名' } })
    expect(inst.data.canSubmit).toBe(false)
  })
})
