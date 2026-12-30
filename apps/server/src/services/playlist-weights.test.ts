import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  activeWeightBoostsOf,
  effectiveWeightBoostOf,
  PLAYLIST_WEIGHT_BOOSTS,
  type PlaylistWeightConfig,
} from './playlist-weights'

describe('首页推荐权重加成', () => {
  it('全局权重加成包含指定的 60748a1fa8a9fcc1，且数值足够大', () => {
    expect(PLAYLIST_WEIGHT_BOOSTS.global['60748a1fa8a9fcc1']).toBeGreaterThanOrEqual(1_000_000)
  })

  it('无当天配置时返回全局权重；同日同句取较大值', () => {
    const config: PlaylistWeightConfig = {
      global: { g1: 100, common: 100 },
      daily: { '2027-01-01': { d1: 200, common: 300 } },
    }
    expect(activeWeightBoostsOf(new Date('2027-01-02T04:00:00Z'), config)).toEqual({ g1: 100, common: 100 })
    expect(activeWeightBoostsOf(new Date('2027-01-01T04:00:00Z'), config)).toEqual({
      g1: 100,
      common: 300,
      d1: 200,
    })
  })

  it('日期按北京时间自然日切换（UTC 跨日边界）', () => {
    const config: PlaylistWeightConfig = {
      global: {},
      daily: { '2027-01-01': { 'new-year': 2_000_000 } },
    }
    /** UTC 2026-12-31 16:30 = 北京时间 2027-01-01 00:30 */
    expect(activeWeightBoostsOf(new Date('2026-12-31T16:30:00Z'), config)).toEqual({ 'new-year': 2_000_000 })
    /** UTC 2026-12-31 15:30 = 北京时间 2026-12-31 23:30 */
    expect(activeWeightBoostsOf(new Date('2026-12-31T15:30:00Z'), config)).toEqual({})
  })

  it('刷到过 / 参与过的候选加成归零，未刷到且未参与才吃加成', () => {
    expect(effectiveWeightBoostOf(1_000_000, { seen: 0, participated: 0 })).toBe(1_000_000)
    expect(effectiveWeightBoostOf(1_000_000, { seen: 1, participated: 0 })).toBe(0)
    expect(effectiveWeightBoostOf(1_000_000, { seen: 0, participated: 1 })).toBe(0)
    expect(effectiveWeightBoostOf(-5, { seen: 0, participated: 0 })).toBe(0)
  })

  it('推荐服务把加成并入统一主权重（参与人数 + 加成），不再另做置顶移首位', () => {
    const source = readFileSync(new URL('./playlist.ts', import.meta.url), 'utf-8')
    expect(source).toContain("import { activeWeightBoostsOf, effectiveWeightBoostOf } from './playlist-weights'")
    expect(source).toContain('const weightBoosts = q.tag ? {} : activeWeightBoostsOf(new Date(cutoff))')
    expect(source).toContain('c.weight = c.participants + effectiveWeightBoostOf(')
    expect(source).toContain(
      '.sort((a, b) => (a.seen ?? 0) - (b.seen ?? 0) || b.weight - a.weight || byFitThenTie(a, b))',
    )
    expect(source).not.toContain('const head: Candidate[] = []')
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
