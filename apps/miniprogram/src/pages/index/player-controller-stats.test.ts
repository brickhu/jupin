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
