import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const ROUTES = read('./leaderboards.ts')
const SERVICE = read('../services/site-rankings.ts')
const INDEX = read('../index.ts')
const SCHEMAS = read('../openapi/site-leaderboard-schemas.ts')

describe('全站排行榜三个公开接口', () => {
  it('三条独立路由：/streak、/participation、/cookies，并挂在 /api/leaderboards', () => {
    expect(ROUTES).toContain("path: '/streak'")
    expect(ROUTES).toContain("path: '/participation'")
    expect(ROUTES).toContain("path: '/cookies'")
    expect(ROUTES).not.toContain("path: '/average'")
    expect(ROUTES).toContain('StreakLeaderboardResponseSchema')
    expect(ROUTES).toContain('ParticipationLeaderboardResponseSchema')
    expect(ROUTES).toContain('CookieLeaderboardResponseSchema')
    expect(INDEX).toContain("app.route('/api/leaderboards', leaderboardsRoutes)")
  })

  it('联战榜：只列正常账号且 streak_days > 0，按天数降序、并列 id 升序', () => {
    expect(SERVICE).toContain('eq(users.status, \'normal\')')
    expect(SERVICE).toContain('gt(users.streakDays, 0)')
    expect(SERVICE).toContain('.orderBy(desc(users.streakDays), asc(users.id))')
  })

  it('参与次数榜：按已出分 submissions 计数（含待确认，逐次计数），降序、并列 id 升序', () => {
    expect(SERVICE).toContain("eq(submissions.status, 'scored')")
    expect(SERVICE).toContain('count(submissions.id)')
    expect(SERVICE).toContain('.groupBy(users.id, users.nickname, users.avatarUrl)')
    expect(SERVICE).toContain('.orderBy(desc(rounds), asc(users.id))')
    expect(SERVICE).toContain('countDistinct(submissions.userId)')
    expect(SERVICE).not.toContain('AVG(')
  })

  it('实时饼干榜：按当前可用余额 users.cookies 降序（不是累计获得），只列 > 0', () => {
    expect(SERVICE).toContain('gt(users.cookies, 0)')
    expect(SERVICE).toContain('.orderBy(desc(users.cookies), asc(users.id))')
    expect(SERVICE).not.toContain('cookieLedger')
  })

  it('响应 schema 与 shared 类型双向对齐（编译期 Equal）', () => {
    expect(SCHEMAS).toContain('StreakLeaderboardRowSchema')
    expect(SCHEMAS).toContain('ParticipationLeaderboardRowSchema')
    expect(SCHEMAS).toContain('CookieLeaderboardRowSchema')
    expect(SCHEMAS).toContain('_StreakResponseParity')
    expect(SCHEMAS).toContain('_ParticipationResponseParity')
    expect(SCHEMAS).toContain('_CookieResponseParity')
  })
})
