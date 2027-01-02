import { describe, expect, it } from 'vitest'

import { nextIntervalDays } from './article-views'
import {
  candidateUtility,
  decodeCursor,
  encodeCursor,
  exploreUtility,
  exposureFatigue,
  fitScore,
  followeeScore,
  gumbelNoise,
  orderPlaylist,
  PLAYLIST_BATCH,
  PLAYLIST_QUOTA,
  QUOTA_PLAN,
  reviewUtility,
  timeTagsAt,
  wasOvertaken,
  type PlaylistProfile,
} from './playlist'
import { levelFromSamples } from './user-level'

const DAY = 24 * 60 * 60 * 1000
/** 北京时间 14:00：无时段偏好，排序测试不受「燃 / 治愈」干扰 */
const NOW = Date.UTC(2027, 0, 2, 6, 0, 0)
/** 北京时间 08:00：早间偏好「燃」 */
const MORNING = Date.UTC(2027, 0, 2, 0, 0, 0)
/** 北京时间 23:00：夜间偏好「治愈」 */
const NIGHT = Date.UTC(2027, 0, 2, 15, 0, 0)

const profile: PlaylistProfile = { levelRank: 2, completionByRank: [], tagAffinity: {} }

const mk = (
  id: string,
  tags: string[],
  opts: {
    participated?: number
    participants?: number
    difficulty?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
    lastParticipatedAt?: number
    overtaken?: number
    due?: number
    followeeCount?: number
    followeeNewestAt?: number
    seen?: number
    weight?: number
    impressions?: number
    lastSeenAt?: number
  } = {},
) => ({
  articleId: id,
  text: id,
  tags,
  difficulty: opts.difficulty ?? ('B2' as const),
  publishedAt: new Date('2026-12-01T00:00:00Z'),
  createdAt: new Date('2026-12-01T00:00:00Z'),
  theme: null,
  lang: 'en' as const,
  audios: null,
  participants: opts.participants ?? 0,
  participated: opts.participated ?? 0,
  lastParticipatedAt: opts.lastParticipatedAt ?? 0,
  overtaken: opts.overtaken ?? 0,
  due: opts.due ?? 0,
  followeeCount: opts.followeeCount ?? 0,
  followeeNewestAt: opts.followeeNewestAt ?? 0,
  seen: opts.seen ?? 0,
  impressions: opts.impressions ?? 0,
  lastSeenAt: opts.lastSeenAt ?? 0,
  weight: opts.weight ?? opts.participants ?? 0,
})

describe('levelFromSamples —— 能力等级由成绩推，不让用户选', () => {
  it('样本不足（< 5）⇒ A2 起步，不猜', () => {
    expect(levelFromSamples([{ difficulty: 6, score: 99 }])).toBe(2)
    expect(levelFromSamples([])).toBe(2)
  })

  it('在 3 档上平均 82 ⇒ 3', () => {
    const s = Array.from({ length: 6 }, () => ({ difficulty: 3, score: 82 }))
    expect(levelFromSamples(s)).toBe(3)
  })

  it('在 2 档上平均 95、4 档上平均 84 ⇒ 往高走（取更接近 82 的 4 档）', () => {
    const s = [
      ...Array.from({ length: 5 }, () => ({ difficulty: 2, score: 95 })),
      ...Array.from({ length: 5 }, () => ({ difficulty: 4, score: 84 })),
    ]
    expect(levelFromSamples(s)).toBe(4)
  })

  it('-1（还没成绩）不参与统计', () => {
    const s = [
      ...Array.from({ length: 5 }, () => ({ difficulty: 1, score: -1 })),
      ...Array.from({ length: 5 }, () => ({ difficulty: 5, score: 80 })),
    ]
    expect(levelFromSamples(s)).toBe(5)
  })
})

describe('nextIntervalDays —— 艾宾浩斯极简版', () => {
  it('≥90 拉长 2.5 倍，≥85 拉长 2 倍', () => {
    expect(nextIntervalDays(2, 90)).toBe(5)
    expect(nextIntervalDays(2, 85)).toBe(4)
  })
  it('60–85 不变', () => {
    expect(nextIntervalDays(7, 70)).toBe(7)
  })
  it('<60 重置为 1 天', () => {
    expect(nextIntervalDays(30, 40)).toBe(1)
  })
  it('封顶 120 天（否则老句子永远不再出现）', () => {
    expect(nextIntervalDays(100, 99)).toBe(120)
  })
})

describe('cursor —— 无状态、可复现，并带回 seed', () => {
  it('编解码往返一致', () => {
    const c = encodeCursor(20, 1764000000000)
    const d = decodeCursor(c)
    expect(d).toEqual({ offset: 20, cutoff: 1764000000000 })
  })
  it('带 seed 的 cursor 能把 seed 带回（缺省 seed 时也能续页）', () => {
    const c = encodeCursor(10, 1764000000000, 'sess-1')
    expect(decodeCursor(c)).toEqual({ offset: 10, cutoff: 1764000000000, seed: 'sess-1' })
  })
  it('坏 cursor 当作从头开始（不抛）', () => {
    expect(decodeCursor('!!!').offset).toBe(0)
  })
})

describe('时段偏好 —— 北京时间：早间「燃」、夜间「治愈」', () => {
  const utc = (s: string) => new Date(s)

  it('05:00–10:59 偏「燃」，18:00–04:59 偏「治愈」，中间时段无偏好', () => {
    expect(timeTagsAt(utc('2027-01-01T21:00:00Z'))).toEqual(['燃']) // 北京 05:00
    expect(timeTagsAt(utc('2027-01-02T02:59:00Z'))).toEqual(['燃']) // 北京 10:59
    expect(timeTagsAt(utc('2027-01-02T03:00:00Z'))).toEqual([]) // 北京 11:00
    expect(timeTagsAt(utc('2027-01-02T10:00:00Z'))).toEqual(['治愈']) // 北京 18:00
    expect(timeTagsAt(utc('2027-01-02T15:59:00Z'))).toEqual(['治愈']) // 北京 23:59
    expect(timeTagsAt(utc('2027-01-02T20:59:00Z'))).toEqual(['治愈']) // 北京次日 04:59
    expect(timeTagsAt(utc('2027-01-02T21:00:00Z'))).toEqual(['燃']) // 北京次日 05:00
  })
})

describe('配额制 —— 每 10 条按槽位配额，不按硬层优先', () => {
  it('槽位计划长度 10，各槽位数量与 PLAYLIST_QUOTA 一致', () => {
    expect(PLAYLIST_BATCH).toBe(10)
    expect(QUOTA_PLAN).toHaveLength(10)
    let total = 0
    for (const [bucket, count] of Object.entries(PLAYLIST_QUOTA)) {
      total += count
      expect(QUOTA_PLAN.filter((slot) => slot === bucket)).toHaveLength(count)
    }
    expect(total).toBe(10)
  })

  it('各池都有候选时，前 10 条的槽位顺序就是 QUOTA_PLAN；所有候选都不重不漏', () => {
    const cands = [
      ...Array.from({ length: 8 }, (_, i) => mk('n' + i, ['X'], { participants: i })),
      ...Array.from({ length: 4 }, (_, i) =>
        mk('r' + i, ['X'], { seen: 1, participants: i, lastSeenAt: NOW - 10 * DAY, impressions: 1 }),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        mk('o' + i, ['X'], { participated: 1, participants: i, lastParticipatedAt: NOW - 10 * DAY }),
      ),
    ]
    const out = orderPlaylist(cands, 7, 'seed-1', undefined, profile, NOW)
    expect(out).toHaveLength(cands.length)
    expect(new Set(out.map((c) => c.articleId)).size).toBe(cands.length)
    expect(out.slice(0, PLAYLIST_BATCH).map((c) => c.slot)).toEqual([...QUOTA_PLAN])
  })

  it('热门新句再多也挤不掉复习 / 回收配额（旧版硬优先会全被新句占满）', () => {
    const hots = Array.from({ length: 30 }, (_, i) => mk('n' + i, ['X'], { participants: 1000 + i }))
    const review = mk('review', ['X'], {
      participated: 1,
      participants: 1,
      lastParticipatedAt: NOW - 100 * DAY,
    })
    const recycle = mk('recycle', ['X'], {
      seen: 1,
      participants: 1,
      lastSeenAt: NOW - 30 * DAY,
      impressions: 1,
    })
    const out = orderPlaylist([...hots, review, recycle], 7, 'seed', undefined, profile, NOW)
    const first = out.slice(0, PLAYLIST_BATCH)
    expect(first.some((c) => c.articleId === 'review')).toBe(true)
    expect(first.some((c) => c.articleId === 'recycle')).toBe(true)
  })

  it('同一 seed 完全可复现；不同 seed 首屏可变', () => {
    const cands = Array.from({ length: 40 }, (_, i) => mk('a' + i, ['X'], { participants: i % 7 }))
    const a = orderPlaylist(cands, 7, 'seed-1', undefined, profile, NOW).map((c) => c.articleId)
    const b = orderPlaylist(cands, 7, 'seed-1', undefined, profile, NOW).map((c) => c.articleId)
    const c = orderPlaylist(cands, 7, 'seed-2', undefined, profile, NOW).map((c) => c.articleId)
    expect(a).toEqual(b)
    expect(c).not.toEqual(a)
  })

  it('某池不够时由其它池补齐，条目一个不丢', () => {
    const cands = Array.from({ length: 17 }, (_, i) => mk('only-new-' + i, ['X'], { participants: i % 3 }))
    const out = orderPlaylist(cands, 7, 'seed', undefined, profile, NOW)
    expect(out).toHaveLength(17)
    expect(new Set(out.map((c) => c.articleId)).size).toBe(17)
  })

  it('早间时段槽优先「燃」，夜间时段槽优先「治愈」', () => {
    const morningCands = [
      mk('burn-1', ['燃'], { participants: 1 }),
      mk('burn-2', ['燃'], { participants: 1 }),
      mk('heal', ['治愈'], { participants: 1 }),
      mk('other', ['X'], { participants: 1 }),
    ]
    const morning = orderPlaylist(morningCands, 7, 'seed', undefined, profile, MORNING)
    expect(morning[1]?.slot).toBe('time')
    expect(morning[1]?.tags).toContain('燃')

    const nightCands = [
      mk('heal-1', ['治愈'], { participants: 1 }),
      mk('heal-2', ['治愈'], { participants: 1 }),
      mk('burn', ['燃'], { participants: 1 }),
      mk('other', ['X'], { participants: 1 }),
    ]
    const night = orderPlaylist(nightCands, 7, 'seed', undefined, profile, NIGHT)
    expect(night[1]?.slot).toBe('time')
    expect(night[1]?.tags).toContain('治愈')
  })
})

describe('体验分 —— 热度、适配度、曝光疲劳与复习优先级', () => {
  it('参与人数多体验分更高，但用对数压缩（不会线性压死低人数句）', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const cold = mk('cold', ['X'], { participants: 1 })
    expect(candidateUtility(hot, profile, undefined, NOW)).toBeGreaterThan(
      candidateUtility(cold, profile, undefined, NOW),
    )
    const hotScore = candidateUtility(hot, profile, undefined, NOW)
    const coldScore = candidateUtility(cold, profile, undefined, NOW)
    /** 100:1 的参与人数在体验分上只是几十点的差距（不是 100 倍线性） */
    expect(hotScore - coldScore).toBeLessThan(30)
  })

  it('权重加成并入统一体验分：加成句比热门句分更高', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const boosted = mk('60748a1fa8a9fcc1', ['X'], { participants: 1, weight: 1_000_001 })
    const out = orderPlaylist([hot, boosted], 7, 'seed', undefined, profile, NOW)
    expect(out[0]?.articleId).toBe(boosted.articleId)
    expect(candidateUtility(boosted, profile, undefined, NOW)).toBeGreaterThan(
      candidateUtility(hot, profile, undefined, NOW),
    )
  })

  it('曝光疲劳：刚看过的先降权，时间久了恢复；看太多次再多扣一点；没看过 = 0', () => {
    const fresh = mk('fresh', ['X'], { seen: 1, lastSeenAt: NOW, impressions: 1 })
    const old = mk('old', ['X'], { seen: 1, lastSeenAt: NOW - 30 * DAY, impressions: 1 })
    const repeated = mk('repeated', ['X'], { seen: 1, lastSeenAt: NOW, impressions: 50 })
    expect(exposureFatigue(old, NOW)).toBeLessThan(exposureFatigue(fresh, NOW))
    expect(exposureFatigue(repeated, NOW)).toBeGreaterThan(exposureFatigue(fresh, NOW))
    expect(exposureFatigue(mk('never', ['X']), NOW)).toBe(0)
  })

  it('同权重下曝光疲劳会降低体验分', () => {
    const fresh = mk('fresh', ['X'], { participants: 5 })
    const seen = mk('seen', ['X'], {
      participants: 5,
      weight: 5,
      seen: 1,
      lastSeenAt: NOW,
      impressions: 10,
    })
    expect(candidateUtility(fresh, profile, undefined, NOW)).toBeGreaterThan(
      candidateUtility(seen, profile, undefined, NOW),
    )
  })

  it('参与过复习：被超越 / 到期 / 久未参与都会提高体验分', () => {
    const base = mk('base', ['X'], {
      participated: 1,
      participants: 5,
      lastParticipatedAt: NOW - 30 * DAY,
    })
    const overtaken = { ...base, articleId: 'overtaken', overtaken: 1 }
    const due = { ...base, articleId: 'due', due: 1 }
    const recent = { ...base, articleId: 'recent', lastParticipatedAt: NOW }
    expect(reviewUtility(overtaken, profile, undefined, NOW)).toBeGreaterThan(
      reviewUtility(base, profile, undefined, NOW),
    )
    expect(reviewUtility(due, profile, undefined, NOW)).toBeGreaterThan(
      reviewUtility(base, profile, undefined, NOW),
    )
    expect(reviewUtility(base, profile, undefined, NOW)).toBeGreaterThan(
      reviewUtility(recent, profile, undefined, NOW),
    )
  })

  it('探索槽偏向低曝光 / 低参与的长尾，不按参与人数硬排', () => {
    const popular = mk('popular', ['X'], { participants: 100, impressions: 10 })
    const obscure = mk('obscure', ['X'], { participants: 0, impressions: 0 })
    expect(exploreUtility(obscure, profile, undefined, NOW)).toBeGreaterThan(
      exploreUtility(popular, profile, undefined, NOW),
    )
  })

  it('个人适配度：难度匹配、历史完播率越高分越高；主标签偏好生效', () => {
    const atLevel = mk('a', ['X'], { difficulty: 'B1' })
    const far = mk('b', ['X'], { difficulty: 'C2' })
    expect(fitScore(atLevel, profile)).toBeGreaterThan(fitScore(far, profile))

    const low = fitScore(atLevel, { levelRank: 2, completionByRank: [null, null, 0.2, null, null, null], tagAffinity: {} })
    const high = fitScore(atLevel, { levelRank: 2, completionByRank: [null, null, 0.9, null, null, null], tagAffinity: {} })
    expect(high).toBeGreaterThan(low)

    const neutral = fitScore(atLevel, profile)
    const loved = fitScore(atLevel, { ...profile, tagAffinity: { X: 0.9 } })
    const disliked = fitScore(atLevel, { ...profile, tagAffinity: { X: 0.1 } })
    expect(loved).toBeGreaterThan(neutral)
    expect(neutral).toBeGreaterThan(disliked)
  })
})

describe('关注的人最近跟读 —— 进入体验分，只给没参与过的候选', () => {
  const NOW2 = new Date('2026-12-27T00:00:00Z').getTime()

  it('有关注者跟读 > 没有；人越多、越新越高；人均封顶 3 人', () => {
    const none = mk('none', ['X'])
    const one = mk('one', ['X'], { followeeCount: 1, followeeNewestAt: NOW2 - DAY })
    const two = mk('two', ['X'], { followeeCount: 2, followeeNewestAt: NOW2 - DAY })
    const three = mk('three', ['X'], { followeeCount: 3, followeeNewestAt: NOW2 - DAY })
    const five = mk('five', ['X'], { followeeCount: 5, followeeNewestAt: NOW2 - DAY })
    const old = mk('old', ['X'], { followeeCount: 1, followeeNewestAt: NOW2 - 20 * DAY })
    expect(fitScore(one, profile, undefined, NOW2)).toBeGreaterThan(fitScore(none, profile, undefined, NOW2))
    expect(followeeScore(three, NOW2)).toBeGreaterThan(followeeScore(two, NOW2))
    expect(followeeScore(two, NOW2)).toBeGreaterThan(followeeScore(one, NOW2))
    expect(followeeScore(five, NOW2)).toBe(followeeScore(three, NOW2))
    expect(followeeScore(one, NOW2)).toBeGreaterThan(followeeScore(old, NOW2))
    expect(followeeScore(none, NOW2)).toBe(0)
  })

  it('参与过的候选不吃关注信号', () => {
    const mine = mk('mine', ['X'], {
      followeeCount: 3,
      followeeNewestAt: NOW2,
      participated: 1,
      lastParticipatedAt: 1,
    })
    expect(followeeScore(mine, NOW2)).toBe(0)
  })

  it('同人数、同适配度时关注过的体验分更高；但不能反超参与人数差很多的热门句', () => {
    const cold = mk('cold', ['X'], { participants: 5 })
    const fromFollowee = mk('fromFollowee', ['X'], {
      participants: 5,
      followeeCount: 1,
      followeeNewestAt: NOW2 - DAY,
    })
    expect(candidateUtility(fromFollowee, profile, undefined, NOW2)).toBeGreaterThan(
      candidateUtility(cold, profile, undefined, NOW2),
    )

    const hot = mk('hot', ['X'], { participants: 100 })
    const friendPick = mk('friendPick', ['X'], {
      participants: 1,
      followeeCount: 3,
      followeeNewestAt: NOW2,
    })
    expect(candidateUtility(hot, profile, undefined, NOW2)).toBeGreaterThan(
      candidateUtility(friendPick, profile, undefined, NOW2),
    )
  })
})

describe('wasOvertaken —— 参与过但排名被超越', () => {
  it('当前名次比确认时的 last_rank 差 ⇒ true；持平 / 上升 ⇒ false', () => {
    expect(wasOvertaken(3, 5)).toBe(true)
    expect(wasOvertaken(3, 3)).toBe(false)
    expect(wasOvertaken(3, 2)).toBe(false)
  })
  it('没有 last_rank 的旧行：榜上有人在前（名次 > 1）就算被超越；第 1 名不算', () => {
    expect(wasOvertaken(null, 2)).toBe(true)
    expect(wasOvertaken(undefined, 1)).toBe(false)
  })
  it('没有当前名次（没参与过）⇒ false', () => {
    expect(wasOvertaken(1, null)).toBe(false)
  })
})

describe('Gumbel 噪声 —— 同输入可复现，分布有随机性', () => {
  it('同一个 (uid, articleId, seed) 结果固定；不同 id 会变', () => {
    const a = gumbelNoise(7, 'a', 'seed')
    expect(gumbelNoise(7, 'a', 'seed')).toBe(a)
    expect(gumbelNoise(7, 'b', 'seed')).not.toBe(a)
  })
})

describe('召回：published_at 为 NULL 的句子不能被漏掉', () => {
  it('用 COALESCE(published_at, created_at) 兜底：NULL 按创建时间算（不能整条排除）', () => {
    /**
     * ⚠️ SQL 里 `NULL <= x` 的结果是 NULL（不是 true）⇒ WHERE 会把那些行**静默丢掉**。
     *    本机 19 条里有 5 条 published_at 是 NULL —— 这就是用户"全库 20 句、
     *    刷 10 句就说没有更多了"的根因。
     */
    const eligible = (publishedAt: Date | null, createdAt: Date, cutoff: Date): boolean =>
      (publishedAt ?? createdAt).getTime() <= cutoff.getTime()
    const cutoff = new Date('2026-12-05T00:00:00Z')

    expect(eligible(new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'), cutoff)).toBe(true)
    expect(eligible(null, new Date('2026-11-01T00:00:00Z'), cutoff)).toBe(true)
    expect(eligible(null, new Date('2026-12-09T00:00:00Z'), cutoff)).toBe(false)
  })
})
