import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  VOICE_CONSENT_VERSION,
  clearVoiceConsent,
  hasVoiceConsent,
  markVoiceConsent,
} from './voice-consent'

const memory = new Map<string, unknown>()

beforeEach(() => {
  memory.clear()
  vi.stubGlobal('wx', {
    getStorageSync: (k: string) => memory.get(k) ?? '',
    setStorageSync: (k: string, v: unknown) => {
      memory.set(k, v)
    },
    removeStorageSync: (k: string) => {
      memory.delete(k)
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('录音采集授权同意记录', () => {
  it('默认未同意；记录当前版本后视为同意', () => {
    expect(hasVoiceConsent()).toBe(false)
    expect(markVoiceConsent()).toBe(true)
    expect(hasVoiceConsent()).toBe(true)
    expect(memory.get('jushuo.voiceConsent')).toMatchObject({ version: VOICE_CONSENT_VERSION })
  })

  it('旧版本同意不算当前版本同意；清除后也要重新同意', () => {
    memory.set('jushuo.voiceConsent', { version: '2025-01-01', acceptedAt: 1 })
    expect(hasVoiceConsent()).toBe(false)
    markVoiceConsent()
    clearVoiceConsent()
    expect(hasVoiceConsent()).toBe(false)
  })

  it('损坏 / 空值 / 存储失败都按未同意处理，不伪造通过', () => {
    memory.set('jushuo.voiceConsent', 'not-an-object')
    expect(hasVoiceConsent()).toBe(false)
    vi.stubGlobal('wx', {
      getStorageSync: () => {
        throw new Error('storage denied')
      },
      setStorageSync: () => {
        throw new Error('storage denied')
      },
      removeStorageSync: () => {},
    })
    expect(hasVoiceConsent()).toBe(false)
    expect(markVoiceConsent()).toBe(false)
  })
})
