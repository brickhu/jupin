import { describe, expect, it } from 'vitest'

import { buildPlayItemInfo, isPlayItemReady } from './play-item-info'

/**
 * ⚠️ 这组用例盯的是"null = 还不知道"这条口径：
 *    统计没拉到不能变成 0，参与没问到不能变成"已参与"。
 */
const base = {
  articleId: 'a1',
  text: 'Hello world.',
  words: ['Hello', 'world.'],
  theme: { bg: '#fff', fg: '#000' },
}

describe('PlayItemInfo 契约', () => {
  it('最小输入也能成型，缺省字段不撒谎', () => {
    const info = buildPlayItemInfo(base)
    expect(info.mine).toEqual({ joined: false, bestScore: null, rank: null, pending: null })
    /** ⭐ 没统计 ⇒ null（"还不知道"），不是 0 */
    expect(info.stats).toEqual({ participants: null, favorites: null, followeeNames: [] })
    expect(info.audio).toBeNull()
    expect(info.timing).toBeNull()
    expect(info.fav).toBe(false)
    expect(info.accountJoined).toBe(true)
  })

  it('账号未加入句拼时 accountJoined=false（缺省按已加入，保持既有未读入口）', () => {
    expect(buildPlayItemInfo({ ...base, accountJoined: false }).accountJoined).toBe(false)
  })

  it('人数确实是 0 时保留 0（0 是答案，不是未知）', () => {
    const info = buildPlayItemInfo({
      ...base,
      stats: { participants: 0, favorites: 0, followeeNames: ['飞', '云', '星'] },
    })
    expect(info.stats.participants).toBe(0)
    expect(info.stats.favorites).toBe(0)
    expect(info.stats.followeeNames).toEqual(['飞', '云'])
  })

  it('⚠️ autoPlay 缺省 true；只有显式 false 才是 false（分享链接首屏不自动播）', () => {
    expect(buildPlayItemInfo(base).autoPlay).toBe(true)
    expect(buildPlayItemInfo({ ...base, autoPlay: false }).autoPlay).toBe(false)
  })

  it('头像最多 4 个（槽位上限一致）', () => {
    const info = buildPlayItemInfo({ ...base, avatars: ['1', '2', '3', '4', '5'] })
    expect(info.avatars).toHaveLength(4)
  })

  it('⭐ 作者署名：有就带下来，缺省 / null 归一化成空串（没有署名不显示）', () => {
    expect(buildPlayItemInfo(base).author).toBe('')
    expect(buildPlayItemInfo({ ...base, author: null }).author).toBe('')
    expect(buildPlayItemInfo({ ...base, author: '  Rumi  ' }).author).toBe('Rumi')
  })

  it('isPlayItemReady：没有 id / 正文 / 音频地址时不算就绪', () => {
    expect(isPlayItemReady(null)).toBe(false)
    expect(isPlayItemReady(buildPlayItemInfo({ ...base, articleId: '' }))).toBe(false)
    expect(isPlayItemReady(buildPlayItemInfo({ ...base, text: '' }))).toBe(false)
    const ok = buildPlayItemInfo({ ...base, audio: { src: 'x.mp3', durationMs: 1, kind: 'us' } })
    expect(isPlayItemReady(ok)).toBe(true)
    const badAudio = buildPlayItemInfo({ ...base, audio: { src: '', durationMs: 1, kind: 'us' } })
    expect(isPlayItemReady(badAudio)).toBe(false)
  })
})
