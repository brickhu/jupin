import { describe, expect, it } from 'vitest'

import { hashAvatarPngUrl, hashAvatarUrl } from './hash-avatar'

describe('DiceBear bears 头像地址 —— userId 作为 seed', () => {
  it('同一个 id 永远同一个 URL；不同 id 不同 seed', () => {
    expect(hashAvatarUrl(7)).toBe(hashAvatarUrl('7'))
    expect(hashAvatarUrl(7)).not.toBe(hashAvatarUrl(8))
    expect(hashAvatarUrl(7)).toContain('api.dicebear.com/11.x/bears/png')
    expect(hashAvatarUrl(7)).toContain('seed=7')
  })

  it('分享卡也拿 PNG（canvas 不能解 SVG）', () => {
    const url = hashAvatarPngUrl(42, 128)
    expect(url).toContain('/bears/png')
    expect(url).toContain('seed=42')
    expect(url).toContain('size=128')
  })

  it('空 id 用 anon，URL 里不会出现空 seed', () => {
    expect(hashAvatarUrl('')).toContain('seed=anon')
    expect(hashAvatarPngUrl(null)).toContain('seed=anon')
  })
})
