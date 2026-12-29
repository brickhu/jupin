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

const SOURCE = strip('./collection.ts')

describe('收藏页加载 —— 不逐条预取不展示的战绩', () => {
  it('只拉收藏列表；不在列表加载后为每条收藏发参与记录请求', () => {
    expect(SOURCE).toContain('const res = await listFavorites()')
    expect(SOURCE).not.toContain('ensureParticipation')
    expect(SOURCE).not.toContain('/api/user/participation')
  })

  it('取消收藏仍先写服务端再更新本地收藏总数', () => {
    expect(SOURCE).toContain('await setFavorite(articleId, false)')
    expect(SOURCE).toContain('noteMyFavoriteToggle(articleId, false)')
  })
})
