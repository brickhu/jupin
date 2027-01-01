import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const ROUTES = read('./leaderboards.ts')
const SERVICE = read('../services/site-rankings.ts')
const INDEX = read('../index.ts')
const SCHEMAS = read('../openapi/site-leaderboard-schemas.ts')

describe('经验排行榜 = 用户积分榜（日榜 / 周榜 / 月榜 / 总榜）', () => {
  it('一个公开积分榜接口：/points?period=day|week|month|total，挂在 /api/leaderboards', () => {
    expect(ROUTES).toContain("path: '/points'")
    expect(ROUTES).toMatch(/\.enum\(\['day', 'week', 'month', 'total'\]\)/)
    expect(ROUTES).toContain('PointsLeaderboardResponseSchema')
    expect(ROUTES).toContain("topPointsLeaderboard(q.period ?? 'total', limit)")
    expect(ROUTES).not.toContain("path: '/streak'")
    expect(ROUTES).not.toContain("path: '/participation'")
    expect(ROUTES).not.toContain("path: '/cookies'")
    expect(INDEX).toContain("app.route('/api/leaderboards', leaderboardsRoutes)")
  })

  it('按积分账本 SUM 排序：只列正常账号、> 0 的榜、并列 userId 升序', () => {
    expect(SERVICE).toContain("eq(users.status, 'normal')")
    expect(SERVICE).toContain('SUM(${pointLedger.delta})')
    expect(SERVICE).toContain('.groupBy(users.id, users.nickname, users.avatarUrl)')
    expect(SERVICE).toContain('.orderBy(desc(points), asc(users.id))')
    expect(SERVICE).toContain('countDistinct(users.id)')
    expect(SERVICE).not.toContain('users.streakDays')
    expect(SERVICE).not.toContain('users.cookies')
    expect(SERVICE).not.toContain('participationCount')
  })

  it('日 / 周 / 月榜按「积分归属时刻」圈时间窗：朗读归提交时刻、背单词归入账时刻', () => {
    expect(SERVICE).toContain("sql<Date>`COALESCE(${submissions.createdAt}, ${pointLedger.createdAt})`")
    expect(SERVICE).toContain('gte(effectivePointTime, start)')
    expect(SERVICE).toContain("if (period === 'day') return dayStartUtc(day)")
    expect(SERVICE).toContain("addDays(day, -daysSinceMonday)")
    expect(SERVICE).toContain("day.slice(0, 7) + '-01'")
    expect(SERVICE).toContain('dayStartUtc(')
    expect(SERVICE).not.toContain('new Date(Date.now()')
  })

  it('响应 schema 与 shared 类型双向对齐（编译期 Equal）', () => {
    expect(SCHEMAS).toContain('PointsLeaderboardRowSchema')
    expect(SCHEMAS).toContain('PointsLeaderboardResponseSchema')
    expect(SCHEMAS).toContain('_PointsRowParity')
    expect(SCHEMAS).toContain('_PointsResponseParity')
    expect(SCHEMAS).not.toContain('StreakLeaderboard')
    expect(SCHEMAS).not.toContain('CookieLeaderboard')
    expect(SCHEMAS).not.toContain('ParticipationLeaderboard')
  })
})
