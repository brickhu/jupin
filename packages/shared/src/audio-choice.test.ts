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


  it('首选美音、三条都在 ⇒ 给美音，不算回退', () => {
    const r = pickAudio({ us, uk }, 'us')
    expect(r.audio).toBe(us)
    expect(r.from).toBe('us')
    expect(r.preferred).toBe(true)
  })

  it('没有美音 ⇒ 回退英音，并如实标出不是首选', () => {
    const r = pickAudio({ uk }, 'us')
    expect(r.audio).toBe(uk)
    expect(r.from).toBe('uk')
    expect(r.preferred).toBe(false)
  })

  it('只有一种口音 ⇒ 就用那唯一的一种（老句库只有美音）', () => {
    expect(pickAudio({ us }, 'uk').from).toBe('us')
    expect(pickAudio({ us }, 'uk').preferred).toBe(false)
    expect(pickAudio({ uk }, 'us').from).toBe('uk')
  })

  it('两种都没有 ⇒ null（调用方隐藏播放入口，不许渲染 404 按钮）', () => {
    expect(pickAudio({}, 'uk').audio).toBeNull()
    expect(pickAudio(null, 'uk').from).toBeNull()
    expect(pickAudio({ us: null, uk: null }, 'us').audio).toBeNull()
  })

  it('选英音时顺序反过来：uk → us', () => {
    expect(pickAudio({ us, uk }, 'uk').from).toBe('uk')
    expect(pickAudio({ us }, 'uk').from).toBe('us')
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
