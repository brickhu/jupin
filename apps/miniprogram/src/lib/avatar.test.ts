import { describe, expect, it } from 'vitest'

import { attachAvatarSrc, resolveAvatarSrc } from './avatar'
import { hashAvatarUrl } from './hash-avatar'

describe('头像唯一规则 —— 有真实头像用真实的，没有就用 id 的 hash-avatar', () => {
  it('avatarUrl 为空 ⇒ hash-avatar（参数是 userId）', async () => {
    await expect(resolveAvatarSrc('', 42)).resolves.toBe(hashAvatarUrl(42))
    await expect(resolveAvatarSrc(null, 'abc')).resolves.toBe(hashAvatarUrl('abc'))
  })

  it('attachAvatarSrc 批量补头像：没头像的行也拿到各 id 的 hash-avatar', async () => {
    const rows = await attachAvatarSrc([
      { avatarUrl: '', userId: 42 },
      { avatarUrl: null, userId: 7 },
    ])
    expect(rows[0]!.avatarSrc).toBe(hashAvatarUrl(42))
    expect(rows[1]!.avatarSrc).toBe(hashAvatarUrl(7))
  })
})
