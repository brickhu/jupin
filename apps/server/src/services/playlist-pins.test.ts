import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { activePinIdsOf, PLAYLIST_PINS, type PlaylistPinConfig } from './playlist-pins'

describe('首页推荐置顶规则', () => {
  it('全局置顶包含指定的 60748a1fa8a9fcc1', () => {
    expect(PLAYLIST_PINS.global).toContain('60748a1fa8a9fcc1')
  })

  it('无当天规则时返回全局置顶', () => {
    const config: PlaylistPinConfig = { global: ['g1'], daily: {} }
    expect(activePinIdsOf(new Date('2027-01-01T04:00:00Z'), config)).toEqual(['g1'])
  })

  it('当天置顶优先于全局，并去重', () => {
    const config: PlaylistPinConfig = {
      global: ['g1', 'g2'],
      daily: { '2027-01-01': ['d1', 'g1'] },
    }
    expect(activePinIdsOf(new Date('2027-01-01T04:00:00Z'), config)).toEqual(['d1', 'g1', 'g2'])
  })

  it('日期按北京时间自然日切换（UTC 跨日边界）', () => {
    const config: PlaylistPinConfig = {
      global: [],
      daily: { '2027-01-01': ['new-year'] },
    }
    /** UTC 2026-12-31 16:30 = 北京时间 2027-01-01 00:30 */
    expect(activePinIdsOf(new Date('2026-12-31T16:30:00Z'), config)).toEqual(['new-year'])
    /** UTC 2026-12-31 15:30 = 北京时间 2026-12-31 23:30 */
    expect(activePinIdsOf(new Date('2026-12-31T15:30:00Z'), config)).toEqual([])
  })

  it('推荐服务会补配置顶句进候选池，并只在默认无范围流使用它', () => {
    const source = readFileSync(new URL('./playlist.ts', import.meta.url), 'utf-8')
    expect(source).toContain("import { activePinIdsOf } from './playlist-pins'")
    expect(source).toContain('const pinIds = q.tag ? [] : activePinIdsOf(new Date(cutoff))')
    expect(source).toContain('...(q.pinIds ?? [])')
    expect(source).toContain('if (!tag && pinIds.length > 0)')
    expect(source).toContain('c.participated === 0 && (c.seen ?? 0) === 0')
  })
})
