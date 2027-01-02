import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  activeWeightBoostsOf,
  effectiveWeightBoostOf,
  normalizePlaylistWeightDate,
  type PlaylistWeightRow,
} from './playlist-weights'

describe('首页推荐权重加成', () => {
  it('同一天读取 global + daily；同日同句取较大值', () => {
    const rows: PlaylistWeightRow[] = [
      { scope: 'global', day: '', articleId: 'g1', boost: 100 },
      { scope: 'global', day: '', articleId: 'common', boost: 100 },
      { scope: 'daily', day: '2027-01-01', articleId: 'd1', boost: 200 },
      { scope: 'daily', day: '2027-01-01', articleId: 'common', boost: 300 },
      { scope: 'daily', day: '2027-01-03', articleId: 'future', boost: 500 },
    ]
    expect(activeWeightBoostsOf(new Date('2027-01-02T04:00:00Z'), rows)).toEqual({ g1: 100, common: 100 })
    expect(activeWeightBoostsOf(new Date('2027-01-01T04:00:00Z'), rows)).toEqual({
      g1: 100,
      common: 300,
      d1: 200,
    })
  })

  it('日期按北京时间自然日切换（UTC 跨日边界）', () => {
    const rows: PlaylistWeightRow[] = [
      { scope: 'daily', day: '2027-01-01', articleId: 'new-year', boost: 2_000_000 },
    ]
    /** UTC 2026-12-31 16:30 = 北京时间 2027-01-01 00:30 */
    expect(activeWeightBoostsOf(new Date('2026-12-31T16:30:00Z'), rows)).toEqual({ 'new-year': 2_000_000 })
    /** UTC 2026-12-31 15:30 = 北京时间 2026-12-31 23:30 */
    expect(activeWeightBoostsOf(new Date('2026-12-31T15:30:00Z'), rows)).toEqual({})
  })

  it('daily 必须带合法北京时间日期；global 不能带 date', () => {
    expect(normalizePlaylistWeightDate('global', null)).toEqual({ ok: true, day: '' })
    expect(normalizePlaylistWeightDate('global', '')).toEqual({ ok: true, day: '' })
    expect(normalizePlaylistWeightDate('global', '2027-01-01')).toEqual({
      ok: false,
      error: 'global 配置不能带 date',
    })
    expect(normalizePlaylistWeightDate('daily', '2027-01-01')).toEqual({ ok: true, day: '2027-01-01' })
    expect(normalizePlaylistWeightDate('daily', '2027-02-30').ok).toBe(false)
    expect(normalizePlaylistWeightDate('daily', '').ok).toBe(false)
  })

  it('刷到过 / 参与过的候选加成归零，未刷到且未参与才吃加成', () => {
    expect(effectiveWeightBoostOf(1_000_000, { seen: 0, participated: 0 })).toBe(1_000_000)
    expect(effectiveWeightBoostOf(1_000_000, { seen: 1, participated: 0 })).toBe(0)
    expect(effectiveWeightBoostOf(1_000_000, { seen: 0, participated: 1 })).toBe(0)
    expect(effectiveWeightBoostOf(-5, { seen: 0, participated: 0 })).toBe(0)
  })

  it('推荐服务把加成并入统一体验分（对数压缩），并按配额 + 加权随机排序', () => {
    const source = readFileSync(new URL('./playlist.ts', import.meta.url), 'utf-8')
    expect(source).toContain("import { loadActiveWeightBoosts, effectiveWeightBoostOf } from './playlist-weights'")
    expect(source).toContain('const weightBoosts = q.tag ? {} : await loadActiveWeightBoosts(new Date(cutoff))')
    expect(source).toContain('c.weight = c.participants + effectiveWeightBoostOf(')
    expect(source).toContain('export const QUOTA_PLAN')
    expect(source).toContain('export const PLAYLIST_QUOTA')
    expect(source).toContain('POPULARITY_SCALE * Math.log1p(Math.max(0, c.weight))')
    expect(source).toContain('SAMPLE_TEMPERATURE * gumbelNoise(')
    expect(source).toContain('savePlaylistSession(')
    expect(source).toContain("from(playlistSessions)")
    expect(source).not.toContain('const head: Candidate[] = []')
  })

  it('权重配置来自数据库，不再写在服务代码里', () => {
    const source = readFileSync(new URL('./playlist-weights.ts', import.meta.url), 'utf-8')
    expect(source).toContain('from(playlistWeightBoosts)')
    expect(source).not.toContain('PLAYLIST_WEIGHT_BOOSTS')
    expect(source).not.toContain('60748a1fa8a9fcc1')
    expect(source).not.toContain('4f59b30ebfd0bf52')
  })

  it('⭐ 加成句在首屏下发时就记曝光回收，避免下次打开仍是它', () => {
    const source = readFileSync(new URL('./playlist.ts', import.meta.url), 'utf-8')
    expect(source).toContain("import { recordArticleViews } from './article-views'")
    expect(source).toContain('if (offset === 0 && q.userId > 0)')
    expect(source).toContain('const consumed = slice')
    expect(source).toContain('.filter((c) => effectiveWeightBoostOf(Number(weightBoosts[c.articleId]) || 0, c) > 0)')
    expect(source).toContain('await recordArticleViews(q.userId, consumed.map((articleId) => ({ articleId })))')
  })
})
