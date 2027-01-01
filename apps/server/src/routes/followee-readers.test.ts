import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const ROUTES = read('./followee-readers.ts')
const SERVICE = read('../services/followee-readers.ts')
const INDEX = read('../index.ts')
const STATS_ROUTE = read('./stats.ts')
const SCHEMAS = read('../openapi/schemas.ts')
const PLAYLIST = read('../services/playlist.ts')

/**
 * ⭐ 关注的人跟读者（prd §7.1c，2026-12-27）：
 *   player 的「飞等N人参与」点名数据 —— 按观看者算、批量、最多一位（最后参与）。
 */
describe('关注的人跟读者 API', () => {
  it('挂在鉴权的 /api/user/followee-readers 下、批量 ≤100', () => {
    expect(INDEX).toContain("app.route('/api/user/followee-readers', followeeReadersRoutes)")
    expect(ROUTES).toContain("path: '/'")
    expect(ROUTES).toContain("security: [{ userToken: [] }]")
    expect(ROUTES).toContain('const MAX_IDS = 100')
    expect(ROUTES).toContain("if (ids.length === 0 || ids.length > MAX_IDS)")
    expect(ROUTES).toContain('followeeReadersOf(ids, c.get(\'userId\'))')
  })

  it('公开参与统计不掺观看者字段：关注者数据走单独的鉴权接口', () => {
    expect(STATS_ROUTE).not.toContain('followee')
    expect(STATS_ROUTE).not.toContain('userFollows')
    expect(SCHEMAS).toContain('FolloweeReadersItemSchema')
    expect(SCHEMAS).toContain('FolloweeReadersResponseSchema')
  })

  it('查询口径：我关注的人（follower_id=观看者）∩ 已确认 participation；一次 JOIN 批量查', () => {
    expect(SERVICE).toContain('eq(userFollows.followerId, viewerId)')
    expect(SERVICE).toContain('eq(userFollows.followeeId, participations.userId)')
    expect(SERVICE).toContain('confirmedParticipation')
    expect(SERVICE).toContain('inArray(participations.articleId, ids)')
    /** 最近一次参与在前：ORDER BY 里 lastAt desc */
    expect(SERVICE).toContain('desc(participations.lastAt)')
    /** 只查一次数据库，不逐句查 */
    expect(SERVICE.match(/await db/g)?.length).toBe(1)
  })

  it('只认最后参与的一位；其昵称缺失时退回不点名；按 ids 零值补齐', () => {
    expect(SERVICE).toContain('FOLLOWEE_READERS_MAX = 1')
    expect(SERVICE).toContain('if (picked.has(row.articleId)) continue')
    expect(SERVICE).toContain('if (!name) continue')
    expect(SERVICE).toContain('[name].slice(0, FOLLOWEE_READERS_MAX)')
    expect(SERVICE).toContain('followeeNames: namesByArticle.get(articleId) ?? []')
    expect(SERVICE).toContain('ids.map((articleId) => ({')
  })
})

describe('召回 / 特征的批量口径（播放列表）', () => {
  it('关注者集合一次查询；近期召回是 30 天 firstAt 窗口内已确认参与，不逐句查', () => {
    expect(PLAYLIST).toContain('FOLLOWEE_WINDOW_DAYS = 30')
    expect(PLAYLIST).toContain('eq(userFollows.followerId, q.userId)')
    expect(PLAYLIST).toContain('gte(participations.firstAt, followeeWindowStart)')
    expect(PLAYLIST).toContain('lte(participations.firstAt, cutoffDate)')
    expect(PLAYLIST).toContain('followeeRecentRows')
    expect(PLAYLIST).toContain('confirmedParticipation')
  })

  it('关注者特征并进参与人数同一条聚合（不扫第二遍），按 cutoff 快照计算', () => {
    expect(PLAYLIST).toContain('followeeCount: sql<number>`SUM(CASE WHEN ${followeeMatch} THEN 1 ELSE 0 END)`')
    expect(PLAYLIST).toContain('followeeNewestMs')
    expect(PLAYLIST).toContain('UNIX_TIMESTAMP(MAX(CASE WHEN ${followeeMatch}')
    expect(PLAYLIST).toContain('lte(participations.firstAt, cutoffDate), confirmedParticipation)')
  })

  it('只给没参与过的候选加 0.1 权重（fitScore 并列细排）；主排序不变', () => {
    expect(PLAYLIST).toContain('followee: 0.1')
    expect(PLAYLIST).toContain('W.followee * followeeScore(c, now)')
    expect(PLAYLIST).toContain('if (c.participated !== 0 || c.followeeCount <= 0 || !c.followeeNewestAt) return 0')
  })
})
