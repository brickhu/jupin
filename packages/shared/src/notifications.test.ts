import { describe, expect, it } from 'vitest'

import {
  NOTIFICATION_KINDS,
  NOTIFICATION_TARGET_TYPES,
  NOTIFICATION_TYPES,
  notificationActionTextOf,
  notificationTypeOf,
} from './notifications'

/**
 * ⭐ 通知类型目录（prd §7.13）—— 新增一种通知只改这一张配置表 + 事件源调 dispatchNotification。
 * 钉住目录本身的约束：kind 唯一、每条字段完整、查表能找到；不再在别处手写文案 / 去向。
 */
describe('通知类型目录', () => {
  it('like / follow / read / overtake / energy 都是目录里的普通条目，kind 唯一且枚举由目录派生', () => {
    expect(NOTIFICATION_TYPES.map((t) => t.kind)).toEqual(['like', 'follow', 'read', 'overtake', 'energy'])
    expect(NOTIFICATION_KINDS).toEqual(['like', 'follow', 'read', 'overtake', 'energy'])
    expect(new Set(NOTIFICATION_KINDS).size).toBe(NOTIFICATION_KINDS.length)
  })

  it('每条都能直接查表：文案 / 点击去向 / 是否带原文 / 去重目标 / 总开关', () => {
    for (const type of NOTIFICATION_TYPES) {
      expect(notificationTypeOf(type.kind)).toBe(type)
      expect(type.actionText.trim().length).toBeGreaterThan(0)
      expect(NOTIFICATION_TARGET_TYPES).toContain(type.target)
      expect(['none', 'article', 'participation', 'custom']).toContain(type.dedupe)
      expect(typeof type.quote).toBe('boolean')
      expect(typeof type.enabled).toBe('boolean')
      expect(typeof type.system).toBe('boolean')
    }
  })

  it('具体配置：被赞去排行榜（按参与）、关注去主页（不展示原文）、朗读动态回首页锁定（按句子）、反超去句子详情、能量补发去能量页（系统通知）', () => {
    expect(notificationTypeOf('like')).toMatchObject({
      actionText: ' 赞了你的朗读',
      target: 'leaderboard',
      quote: true,
      dedupe: 'participation',
    })
    expect(notificationTypeOf('follow')).toMatchObject({
      actionText: ' 关注了你',
      target: 'profile',
      quote: false,
      dedupe: 'none',
    })
    expect(notificationTypeOf('read')).toMatchObject({
      actionText: ' 读了新句子',
      target: 'home',
      quote: true,
      dedupe: 'article',
    })
    expect(notificationTypeOf('overtake')).toMatchObject({
      actionText: ' 超越了你的朗读，你目前位列第{rank}名',
      target: 'article',
      quote: true,
      dedupe: 'custom',
      enabled: true,
      system: false,
    })
    expect(notificationTypeOf('energy')).toMatchObject({
      target: 'energy',
      dedupe: 'custom',
      quote: false,
      system: true,
      enabled: true,
    })
    expect(notificationTypeOf('energy')!.actionText).toContain('20%')
    expect(NOTIFICATION_TARGET_TYPES).toContain('home')
    expect(NOTIFICATION_TARGET_TYPES).toContain('energy')
  })

  it('{rank} 按事件快照填充；没有占位的文案原样返回', () => {
    const overtake = notificationTypeOf('overtake')!
    expect(notificationActionTextOf(overtake, 3)).toBe(' 超越了你的朗读，你目前位列第3名')
    expect(notificationActionTextOf(notificationTypeOf('like')!, 3)).toBe(' 赞了你的朗读')
    expect(notificationActionTextOf(notificationTypeOf('like')!)).toBe(' 赞了你的朗读')
  })

  it('不认识的 kind 返回 undefined（服务端按「未知不写 / 不展示」处理）', () => {
    expect(notificationTypeOf('nope')).toBeUndefined()
    expect(notificationTypeOf('')).toBeUndefined()
  })
})
