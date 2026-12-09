import { describe, expect, it } from 'vitest'

import { participationEntrancePath, participationSharePath } from './share-path'

const ID = '0123456789abcdef01234567'

describe('分享战绩的页面路径', () => {
  it('小程序码 path：无前导斜杠，带 participation + autoplay=false', () => {
    expect(participationSharePath(ID)).toBe(
      'pages/index/index?participation=0123456789abcdef01234567&autoplay=false',
    )
  })

  it('图片消息入口：只多一个前导斜杠（同一条路径，别手写第二份）', () => {
    expect(participationEntrancePath(ID)).toBe('/' + participationSharePath(ID))
    expect(participationEntrancePath(ID).startsWith('/pages/index/index?')).toBe(true)
  })
})
