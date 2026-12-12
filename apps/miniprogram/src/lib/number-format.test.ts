import { describe, expect, it } from 'vitest'
import { compactNumber, streakDaysText } from './number-format'

describe('compactNumber', () => {
  it('⭐ 三位数以内原样，超过后 k / m / b', () => {
    expect(compactNumber(0)).toBe('0')
    expect(compactNumber(999)).toBe('999')
    expect(compactNumber(1000)).toBe('1k')
    expect(compactNumber(1100)).toBe('1.1k')
    expect(compactNumber(9999)).toBe('10k')
    expect(compactNumber(100_000)).toBe('100k')
    expect(compactNumber(999_999)).toBe('999k')
    expect(compactNumber(1_000_000)).toBe('1m')
    expect(compactNumber(1_100_000)).toBe('1.1m')
    expect(compactNumber(1_000_000_000)).toBe('1b')
  })

  it('⭐ 脏值不炸', () => {
    expect(compactNumber(-1)).toBe('0')
    expect(compactNumber(Number.NaN)).toBe('0')
    expect(compactNumber(Infinity)).toBe('0')
  })
})

describe('streakDaysText', () => {
  it('⭐ 一年以内原样，超过折成 N年M天', () => {
    expect(streakDaysText(0)).toBe('0天')
    expect(streakDaysText(365)).toBe('365天')
    expect(streakDaysText(366)).toBe('1年1天')
    expect(streakDaysText(730)).toBe('2年')
    expect(streakDaysText(731)).toBe('2年1天')
  })
})
