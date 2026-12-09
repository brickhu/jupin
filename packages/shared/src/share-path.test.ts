import { describe, expect, it } from 'vitest'

import { participationEntrancePath, participationSharePath } from './share-path'

const ID = '0123456789abcdef01234567'

describe('分享战绩的页面路径', () => {
  it('默认分享：只有 participation（带它就不自动播、弹回流浮层）', () => {
    expect(participationSharePath(ID)).toBe(
      'pages/index/index?participation=0123456789abcdef01234567',
    )
    expect(participationSharePath(ID)).not.toContain('autoplay')
  })

  it('带语音分享：多一个 audio=true；入口路径只多前导斜杠', () => {
    expect(participationSharePath(ID, true)).toBe(
      'pages/index/index?participation=0123456789abcdef01234567&audio=true',
    )
    expect(participationEntrancePath(ID, true)).toBe('/' + participationSharePath(ID, true))
    expect(participationEntrancePath(ID)).toBe('/' + participationSharePath(ID))
  })
})
