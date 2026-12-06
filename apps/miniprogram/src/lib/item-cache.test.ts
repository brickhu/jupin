import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as me from './store'
import { readParticipation, writeParticipation } from './item-cache'

/**
 * ⚠️ 这条测试盯的是一个**会串账号**的 bug（用户 2026-12-06）：
 *    参与记录是「**我**在这一句上做过什么」，落盘时 key 必须带 uid；
 *    只用 articleId ⇒ 换账号登录时，上一个账号的战绩会显示给下一个人。
 */
const storage = new Map<string, unknown>()

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('wx', {
    getStorageSync: (k: string) => storage.get(k) ?? '',
    setStorageSync: (k: string, v: unknown) => storage.set(k, v),
    removeStorageSync: (k: string) => storage.delete(k),
  })
})

const record = (score: number): never =>
  ({ articleId: 'a1', bestScore: score, bestSubmissionId: 's' + score }) as never

/**
 * 把 store 里的"我"换成指定 uid。
 * ⚠️ 走真实入口：`applyProfile` 写 userInfo + session=ready；`clearIdentity` 清成未注册态。
 */
function asUser(uid: number | null): void {
  if (uid === null) me.clearIdentity()
  else me.applyProfile({ id: uid } as never)
}

describe('item-cache · 参与记录按 uid 分键', () => {
  it('⭐ 同一句、不同 uid ⇒ 互不可见（换账号不串战绩）', () => {
    asUser(1)
    writeParticipation('a1', record(91))
    expect(readParticipation('a1')?.bestScore).toBe(91)

    asUser(2)
    expect(readParticipation('a1')).toBeUndefined()

    asUser(1)
    expect(readParticipation('a1')?.bestScore).toBe(91)
  })

  it('没有 uid（未加入 / 身份未定）⇒ 不读也不写', () => {
    asUser(null)
    writeParticipation('a1', record(88))
    expect(readParticipation('a1')).toBeUndefined()
    /** 落盘那张表里也不该出现任何条目 */
    expect(JSON.stringify([...storage.values()])).not.toContain('88')
  })
})
