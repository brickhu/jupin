import { describe, expect, it } from 'vitest'

import { isParticipationId, parseShareLaunch } from './share-link'

const ID = '0123456789abcdef01234567'

describe('parseShareLaunch —— 扫码进首页时认哪些参数', () => {
  it('默认链接：只有 participation，不带语音', () => {
    expect(parseShareLaunch({ participation: ID })).toEqual({
      participationId: ID,
      audio: false,
    })
  })

  it('带语音链接：audio=true', () => {
    expect(parseShareLaunch({ participation: ID, audio: 'true' })).toEqual({
      participationId: ID,
      audio: true,
    })
  })

  it('没有 participation 就不是分享链接', () => {
    expect(parseShareLaunch(undefined)).toEqual({ participationId: '', audio: false })
    expect(parseShareLaunch({ audio: 'true' })).toEqual({ participationId: '', audio: false })
  })

  it('scene 里是整段查询串（unlimited 码的形态）', () => {
    const scene = encodeURIComponent('participation=' + ID + '&audio=true')
    expect(parseShareLaunch({ scene })).toEqual({ participationId: ID, audio: true })
  })

  it('scene 直接是 id（最常见）', () => {
    expect(parseShareLaunch({ scene: ID })).toEqual({ participationId: ID, audio: false })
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
