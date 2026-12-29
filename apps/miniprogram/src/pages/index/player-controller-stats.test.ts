import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const strip = (p: string) =>
  readFileSync(new URL(p, import.meta.url), 'utf-8')
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

const SOURCE = strip('./player-controller.ts')

function fnBody(name: string): string {
  const i = SOURCE.indexOf('function ' + name + '(')
  expect(i, '找不到函数 ' + name).toBeGreaterThan(-1)
  const end = SOURCE.indexOf('\n  }\n', i)
  return SOURCE.slice(i, end === -1 ? undefined : end)
}

describe('首页次要数据加载 —— 不重复请求刚拿到的统计', () => {
  it('refreshSecondary 先看刚拉到的回执；非 force 只补缺少的那一块', () => {
    const body = fnBody('refreshSecondary')
    expect(body).toContain('statsFreshnessOf(articleId)')
    expect(body).toContain('const needPublic = force || !fresh.participation || !fresh.favorite')
    expect(body).toContain('const needFollowee = force || (me.hasJoined() && !fresh.followeeNames)')
    expect(body).toContain('if (needPublic)')
    expect(body).toContain('withFolloweeNames: needFollowee')
    expect(body).toContain('else if (needFollowee)')
    expect(body).toContain('ensureFolloweeNames([articleId])')
  })

  it('收藏成功只刷新收藏总数，不重拉参与统计与关注者点名', () => {
    const body = fnBody('toggleFav')
    expect(body).toContain('ensureFavoriteCounts([articleId])')
    expect(body).not.toContain('ensureStats([articleId])')
  })
})

describe('未加入用户不请求「我是否收藏」', () => {
  it('fetchFavorited 收在 hasJoined 之后；未加入 / 身份未知不发请求', () => {
    const body = fnBody('refreshFavoriteOf')
    expect(body).toContain('!me.hasJoined()')
    expect(body).toContain('fetchFavorited(articleId)')
    const secondary = fnBody('refreshSecondary')
    expect(secondary).toContain('refreshFavoriteOf(articleId)')
    expect(secondary).not.toContain('fetchFavorited(articleId)')
  })

  it('身份确认已加入后补拉收藏态；身份变化会清掉旧收藏缓存', () => {
    expect(SOURCE).toContain('if (st.userInfo) refreshFavoriteOf(id)')
    expect(SOURCE).toContain('for (const key of Object.keys(favCache)) delete favCache[key]')
  })
})

describe('收藏点击的身份拦截', () => {
  it('toggleFav 先过 ensureAuthed，再乐观更新 / 请求收藏', () => {
    const body = fnBody('toggleFav')
    const auth = body.indexOf('const auth = await ensureAuthed()')
    const prev = body.indexOf('const prev = favCache[articleId] === true')
    const request = body.indexOf('await setFavorite(articleId, want)')
    expect(auth).toBeGreaterThan(-1)
    expect(prev).toBeGreaterThan(auth)
    expect(request).toBeGreaterThan(auth)
    expect(body).toContain("if (auth !== 'joined')")
    expect(body).toContain("if (auth === 'unknown') host.toast(AUTH_RETRY_HINT)")
  })
})
