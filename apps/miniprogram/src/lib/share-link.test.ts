import { describe, expect, it } from 'vitest'

import { isParticipationId, parseShareLaunch } from './share-link'

const ID = '0123456789abcdef01234567'

describe('parseShareLaunch —— 扫码进首页时认哪些参数', () => {
  it('小程序码的 path 参数：participation + autoplay=false', () => {
    expect(parseShareLaunch({ participation: ID, autoplay: 'false' })).toEqual({
      participationId: ID,
      autoplay: false,
    })
  })

  it('缺省 autoplay = true（普通打开照常自动播）', () => {
    expect(parseShareLaunch({ participation: ID })).toEqual({
      participationId: ID,
      autoplay: true,
    })
    expect(parseShareLaunch(undefined)).toEqual({
      participationId: '',
      autoplay: true,
    })
  })

  it('scene 里是整段查询串（unlimited 码的形态）', () => {
    const scene = encodeURIComponent('participation=' + ID + '&autoplay=false')
    expect(parseShareLaunch({ scene })).toEqual({
      participationId: ID,
      autoplay: false,
    })
  })

  it('scene 直接是 id（最常见），autoplay 保持默认 true', () => {
    expect(parseShareLaunch({ scene: ID })).toEqual({
      participationId: ID,
      autoplay: true,
    })
  })

  it('⚠️ 显式 query 优先于 scene；形状不对的 id 一律当没有', () => {
    expect(
      parseShareLaunch({ participation: ID, scene: 'participation=ffffffffffffffffffffffff' }).participationId,
    ).toBe(ID)
    expect(parseShareLaunch({ participation: 'not-an-id' }).participationId).toBe('')
    expect(parseShareLaunch({ scene: 'javascript:alert(1)' }).participationId).toBe('')
  })

  it('isParticipationId 只认 24 位小写十六进制', () => {
    expect(isParticipationId(ID)).toBe(true)
    expect(isParticipationId('ABCDEF0123456789ABCDEF01')).toBe(false)
    expect(isParticipationId('abc')).toBe(false)
  })
})
