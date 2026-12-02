import { describe, expect, it } from 'vitest'
import {
  ACCENTS,
  DEFAULT_ACCENT,
  normalizeAccent,
  otherAccent,
  pickAudio,
} from './audio-choice'

describe('口音与标准音回退', () => {
  const us = { full: 'us.mp3' }
  const uk = { full: 'uk.mp3' }
  const generic = { full: 'g.mp3' }

  it('首选美音、三条都在 ⇒ 给美音，不算回退', () => {
    const r = pickAudio({ us, uk, generic }, 'us')
    expect(r.audio).toBe(us)
    expect(r.from).toBe('us')
    expect(r.preferred).toBe(true)
  })

  it('没有美音 ⇒ 回退英音，并如实标出不是首选', () => {
    const r = pickAudio({ uk, generic }, 'us')
    expect(r.audio).toBe(uk)
    expect(r.from).toBe('uk')
    expect(r.preferred).toBe(false)
  })

  it('英/美都没有 ⇒ 回退通用音（老句库就是这一条）', () => {
    const r = pickAudio({ generic }, 'us')
    expect(r.audio).toBe(generic)
    expect(r.from).toBe('generic')
  })

  it('三样都没有 ⇒ null（调用方隐藏播放入口，不许渲染 404 按钮）', () => {
    expect(pickAudio({}, 'uk').audio).toBeNull()
    expect(pickAudio(null, 'uk').from).toBeNull()
    expect(pickAudio({ us: null, uk: null, generic: null }, 'us').audio).toBeNull()
  })

  it('选英音时顺序反过来：uk → us → generic', () => {
    expect(pickAudio({ us, uk }, 'uk').from).toBe('uk')
    expect(pickAudio({ us, generic }, 'uk').from).toBe('us')
    expect(pickAudio({ generic }, 'uk').from).toBe('generic')
  })

  it('非法首选按默认口音处理，不抛', () => {
    const r = pickAudio({ us, uk }, 'en-US' as never)
    expect(r.from).toBe(DEFAULT_ACCENT)
  })

  it('normalizeAccent / otherAccent 的基本性质', () => {
    expect(ACCENTS).toEqual(['us', 'uk'])
    expect(normalizeAccent(' US ')).toBe('us')
    expect(normalizeAccent('uk')).toBe('uk')
    expect(normalizeAccent('jp')).toBeNull()
    expect(normalizeAccent(null)).toBeNull()
    expect(otherAccent('us')).toBe('uk')
    expect(otherAccent('uk')).toBe('us')
  })
})
