import { describe, expect, it } from 'vitest'

import { articleEntrancePath, articleSharePath, participationEntrancePath, participationSharePath } from './share-path'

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

describe('金句分享的页面路径（prd §7.11b）', () => {
  const ARTICLE = '0123456789abcdef'

  it('⭐ 带 articleId = 锁到这一句；不带 participation / audio', () => {
    expect(articleSharePath(ARTICLE)).toBe('pages/index/index?articleId=0123456789abcdef')
    expect(articleSharePath(ARTICLE)).not.toContain('participation=')
    expect(articleSharePath(ARTICLE)).not.toContain('audio=')
  })

  it('入口路径只多前导斜杠（两条路径不能混）', () => {
    expect(articleEntrancePath(ARTICLE)).toBe('/' + articleSharePath(ARTICLE))
  })
})
