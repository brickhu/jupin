import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const ROUTES = read('./participation-likes.ts')
const SERVICE = read('../services/participation-likes.ts')
const INDEX = read('../index.ts')
const LIST = read('../services/article-participations.ts')
const PARTICIPATION_ROUTE = read('./participation.ts')
const MIGRATION = read('../../drizzle/0098_participation_likes.sql')
const SCHEMA = read('../db/schema.ts')

/**
 * ⭐ 参与点赞（2026-12-18）—— 赞的是**参与记录**（一人一句一行），不是 submission。
 * 钉住：鉴权 / 一人一次 / 可取消 / 幂等 / likeCount / 只赞已确认的参与。
 */
describe('参与点赞 API', () => {
  it('挂在鉴权的 /api/user/* 下：GET 我的点赞、PUT 赞、DELETE 取消', () => {
    expect(INDEX).toContain("app.route('/api/user/participation-likes', participationLikesRoutes)")
    expect(ROUTES).toContain("method: 'get'")
    expect(ROUTES).toContain("path: '/{participationId}'")
    expect(ROUTES).toContain("method: 'put'")
    expect(ROUTES).toContain("method: 'delete'")
    expect(ROUTES).toContain('security: [{ userToken: [] }]')
  })

  it('一人 × 一条参与记录最多 1 个赞（复合主键）；重复 PUT / DELETE 都幂等', () => {
    expect(MIGRATION).toContain('PRIMARY KEY(`participation_id`,`user_id`)')
    expect(SERVICE).toContain('.ignore()')
    expect(SERVICE).toContain('eq(participationLikes.userId, userId)')
    expect(SERVICE).toContain('eq(participationLikes.participationId, participationId)')
  })

  it('只让已确认（上榜）的参与被点赞；返回权威 likeCount', () => {
    expect(SERVICE).toContain('confirmedParticipation')
    expect(SERVICE).toContain('likeCount')
    expect(SERVICE).toContain('count()')
    expect(ROUTES).toContain('setParticipationLike(')
  })

  it('外键级联：参与行被重建清掉时，点赞跟着走（不留无主数据）', () => {
    expect(MIGRATION).toContain('ON DELETE cascade')
    expect(SCHEMA).toContain("mysqlTable('participation_likes'")
  })

  it('点赞数公开聚合在榜单行里；「我赞没赞」只在鉴权接口 —— 公开榜单不带我的字段', () => {
    expect(LIST).toContain('likeCount')
    expect(LIST).toContain('participationLikes')
    expect(ROUTES).toContain('listMyParticipationLikes')
    expect(ROUTES).not.toContain('likedByMe')
  })
})

describe('排行榜行补的字段（2026-12-18）', () => {
  it('卡片要的：reachedAt / scoreParts / 精简 wordScores / bestSubmissionId / bestDurationMs / likeCount', () => {
    for (const key of [
      'reachedAt',
      'scoreParts',
      'wordScores',
      'bestSubmissionId',
      'bestDurationMs',
      'likeCount',
    ]) {
      expect(LIST).toContain(key)
    }
    expect(LIST).toContain('bestWordScores')
    expect(LIST).toContain('submissions.wordScores')
  })
})

describe('排行榜点听：公开的参与录音接口', () => {
  it('GET /api/participation/{id}/audio 只下发被采纳录音的可播地址；沿用 participationRecordById(withAudio)', () => {
    expect(PARTICIPATION_ROUTE).toContain("path: '/{id}/audio'")
    expect(PARTICIPATION_ROUTE).toContain('participationRecordById(id, { withAudio: true })')
    expect(PARTICIPATION_ROUTE).toContain("audio: null")
    expect(PARTICIPATION_ROUTE).toContain("kind: /^cloud:\\/\\//.test(src)")
  })

  it('没有把 submission 的本人音频通道放开（它仍由 /api/challenge 的 owner 判据守着）', () => {
    expect(PARTICIPATION_ROUTE).not.toContain('viewerIsOwner')
    expect(PARTICIPATION_ROUTE).not.toContain('fetchSubmissionAudio')
  })
})
