import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const ROUTES = read('./leaderboards.ts')
const SERVICE = read('../services/site-rankings.ts')
const INDEX = read('../index.ts')
const SCHEMAS = read('../openapi/site-leaderboard-schemas.ts')

describe('全站排行榜三个公开接口', () => {
  it('三条独立路由：/streak、/average、/cookies，并挂在 /api/leaderboards', () => {
    expect(ROUTES).toContain("path: '/streak'")
    expect(ROUTES).toContain("path: '/average'")
    expect(ROUTES).toContain("path: '/cookies'")
    expect(ROUTES).toContain('StreakLeaderboardResponseSchema')
    expect(ROUTES).toContain('AverageLeaderboardResponseSchema')
    expect(ROUTES).toContain('CookieLeaderboardResponseSchema')
    expect(INDEX).toContain("app.route('/api/leaderboards', leaderboardsRoutes)")
  })

  it('联战榜：只列正常账号且 streak_days > 0，按天数降序、并列 id 升序', () => {
    expect(SERVICE).toContain('eq(users.status, \'normal\')')
    expect(SERVICE).toContain('gt(users.streakDays, 0)')
    expect(SERVICE).toContain('.orderBy(desc(users.streakDays), asc(users.id))')
  })

  it('平均成绩榜：只聚合已确认参与记录，按平均 best_score 降序、并列 id 升序', () => {
    expect(SERVICE).toContain('confirmedParticipation')
    expect(SERVICE).toContain('AVG(${participations.bestScore})')
    expect(SERVICE).toContain('.groupBy(users.id, users.nickname, users.avatarUrl)')
    expect(SERVICE).toContain('.orderBy(desc(avgScore), asc(users.id))')
    expect(SERVICE).toContain('countDistinct(participations.userId)')
  })

  it('实时饼干榜：按当前可用余额 users.cookies 降序（不是累计获得），只列 > 0', () => {
    expect(SERVICE).toContain('gt(users.cookies, 0)')
    expect(SERVICE).toContain('.orderBy(desc(users.cookies), asc(users.id))')
    expect(SERVICE).not.toContain('cookieLedger')
  })

  it('响应 schema 与 shared 类型双向对齐（编译期 Equal）', () => {
    expect(SCHEMAS).toContain('StreakLeaderboardRowSchema')
    expect(SCHEMAS).toContain('AverageLeaderboardRowSchema')
    expect(SCHEMAS).toContain('CookieLeaderboardRowSchema')
    expect(SCHEMAS).toContain('_StreakResponseParity')
    expect(SCHEMAS).toContain('_AverageResponseParity')
    expect(SCHEMAS).toContain('_CookieResponseParity')
  })
})
