import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { VOICE_CONSENT_VERSION, markVoiceConsent } from './voice-consent'

const memory = new Map<string, unknown>()

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('wx', {
    setStorageSync: (k: string, v: unknown) => {
      memory.set(k, v)
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('加入页录音采集协议同意记录', () => {
  it('注册成功后记录当前协议版本与同意时间', () => {
    expect(markVoiceConsent()).toBe(true)
    expect(memory.get('jushuo.voiceConsent')).toMatchObject({ version: VOICE_CONSENT_VERSION })
  })

  it('本地存储失败不抛错、不假装记录成功，也不影响加入流程', () => {
    vi.stubGlobal('wx', {
      setStorageSync: () => {
        throw new Error('storage denied')
      },
    })
    expect(markVoiceConsent()).toBe(false)
    expect(memory.size).toBe(0)
  })
})
