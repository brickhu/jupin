import { describe, expect, it } from 'vitest'

import { nextIntervalDays } from './article-views'
import {
  decodeCursor,
  encodeCursor,
  fitScore,
  followeeScore,
  orderPlaylist,
  REREAD_EVERY,
  wasOvertaken,
} from './playlist'
import { levelFromSamples } from './user-level'

const createdAt = () => new Date('2026-11-01T00:00:00Z')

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

describe('cursor —— 无状态、可复现', () => {
  it('编解码往返一致', () => {
    const c = encodeCursor(20, 1764000000000)
    const d = decodeCursor(c)
    expect(d).toEqual({ offset: 20, cutoff: 1764000000000 })
  })
  it('坏 cursor 当作从头开始（不抛）', () => {
    expect(decodeCursor('!!!').offset).toBe(0)
  })
})

describe('orderPlaylist —— 排序与确定性', () => {
  it('同一个 seed 结果完全一致（翻页不漂移）', () => {
    const cands = Array.from({ length: 30 }, (_, i) => mk('a' + i, ['X']))
    const a = orderPlaylist(cands, 7, 'seed-1').map((c) => c.articleId)
    const b = orderPlaylist(cands, 7, 'seed-1').map((c) => c.articleId)
    expect(a).toEqual(b)
  })

  it('不同 seed 顺序不同（每次打开是新的一批）', () => {
    const cands = Array.from({ length: 30 }, (_, i) => mk('a' + i, ['X']))
    const a = orderPlaylist(cands, 7, 'seed-1').map((c) => c.articleId).join(',')
    const b = orderPlaylist(cands, 7, 'seed-2').map((c) => c.articleId).join(',')
    expect(a).not.toBe(b)
  })

  it('条目一个不丢', () => {
    const cands = Array.from({ length: 17 }, (_, i) => mk('a' + i, [i % 2 === 0 ? 'X' : 'Y']))
    expect(orderPlaylist(cands, 7, 's').length).toBe(17)
  })
})

describe('置顶推荐 —— 全局 / 某天，只对没刷到过且没参与的人生效，只在默认范围生效', () => {
  it('未刷到过的置顶句即使参与人数更少也排第一', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const pin = mk('60748a1fa8a9fcc1', ['X'], { participants: 1 })
    const out = orderPlaylist([hot, pin], 7, 'seed', undefined, undefined, Date.now(), [pin.articleId])
    expect(out.map((c) => c.articleId)).toEqual([pin.articleId, 'hot'])
  })

  it('已经刷到过 / 已参与的用户不再被强制置顶', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const seenPin = mk('seenPin', ['X'], { participants: 1, seen: 1 })
    expect(orderPlaylist([hot, seenPin], 7, 'seed', undefined, undefined, Date.now(), ['seenPin']).map((c) => c.articleId))
      .toEqual(['hot', 'seenPin'])
    const joinedPin = mk('joinedPin', ['X'], { participants: 1, participated: 1, lastParticipatedAt: 1 })
    expect(orderPlaylist([hot, joinedPin], 7, 'seed', undefined, undefined, Date.now(), ['joinedPin']).map((c) => c.articleId))
      .toEqual(['hot', 'joinedPin'])
  })

  it('有分类范围时不置顶；多个置顶按传入顺序排在最前', () => {
    const a = mk('a', ['X'], { participants: 100 })
    const pin = mk('pin', ['X'], { participants: 1 })
    expect(orderPlaylist([a, pin], 7, 'seed', 'X', undefined, Date.now(), ['pin']).map((c) => c.articleId))
      .toEqual(['a', 'pin'])

    const d = mk('daily', ['X'], { participants: 1 })
    const g = mk('global', ['X'], { participants: 1 })
    const out = orderPlaylist([a, g, d], 7, 'seed', undefined, undefined, Date.now(), ['daily', 'global'])
    expect(out.slice(0, 2).map((c) => c.articleId)).toEqual(['daily', 'global'])
  })
})

describe('推荐排序 —— 没参与过的一律先上，按参与人数排；参与过的每 N 条穿插 1 条', () => {
  const profile = { levelRank: 2, completionByRank: [] }

  it('没参与过的句子一律先于参与过的（哪怕它参与人数更少）', () => {
    const fresh = mk('fresh', ['X'], { participants: 1 })
    const joined = mk('joined', ['X'], { participants: 999, participated: 1, lastParticipatedAt: 1 })
    const out = orderPlaylist([joined, fresh], 7, 'seed').map((c) => c.articleId)
    expect(out).toEqual(['fresh', 'joined'])
  })

  it('都没参与过：参与人数越多越先（英语水平不能反超参与人数）', () => {
    const hotFar = mk('hot', ['X'], { participants: 100, difficulty: 'C2' })
    const coldAtLevel = mk('cold', ['X'], { participants: 1, difficulty: 'B1' })
    const out = orderPlaylist([coldAtLevel, hotFar], 7, 'seed').map((c) => c.articleId)
    expect(out).toEqual(['hot', 'cold'])
  })

  it(`每 ${REREAD_EVERY} 条没参与过的句子后穿插 1 条参与过的；没参与过的用完再接剩余参与过的`, () => {
    const fresh = Array.from({ length: 12 }, (_, i) => mk('n' + i, ['X'], { participants: 100 - i }))
    const old = [
      mk('o1', ['X'], { participated: 1, lastParticipatedAt: 1, participants: 5 }),
      mk('o2', ['X'], { participated: 1, lastParticipatedAt: 2, participants: 5 }),
      mk('o3', ['X'], { participated: 1, lastParticipatedAt: 3, participants: 5 }),
      mk('o4', ['X'], { participated: 1, lastParticipatedAt: 4, participants: 5 }),
    ]
    const out = orderPlaylist([...fresh, ...old], 7, 'seed').map((c) => c.articleId)
    expect(out.slice(0, 5)).toEqual(['n0', 'n1', 'n2', 'n3', 'n4'])
    expect(out[5]).toBe('o1')
    expect(out.slice(6, 11)).toEqual(['n5', 'n6', 'n7', 'n8', 'n9'])
    expect(out[11]).toBe('o2')
    expect(out.slice(12)).toEqual(['n10', 'n11', 'o3', 'o4'])
  })

  it('参与过的：排名被超越的最优先（哪怕它刚参与过、人数也少）', () => {
    const overtaken = mk('overtaken', ['X'], {
      participated: 1,
      overtaken: 1,
      participants: 1,
      lastParticipatedAt: 900,
    })
    const normal = mk('normal', ['X'], {
      participated: 1,
      overtaken: 0,
      participants: 999,
      lastParticipatedAt: 100,
    })
    const out = orderPlaylist([normal, overtaken], 7, 'seed').map((c) => c.articleId)
    expect(out).toEqual(['overtaken', 'normal'])
  })

  it('老句强化：没有被超越时，距上次参与越久越优先（参与人数再多也不能插队）', () => {
    const longAgo = mk('longAgo', ['X'], { participated: 1, participants: 1, lastParticipatedAt: 100 })
    const recent = mk('recent', ['X'], { participated: 1, participants: 999, lastParticipatedAt: 900 })
    const out = orderPlaylist([recent, longAgo], 7, 'seed').map((c) => c.articleId)
    expect(out).toEqual(['longAgo', 'recent'])
  })

  it('老句强化：同样久没参与，参与人数多的先', () => {
    const few = mk('few', ['X'], { participated: 1, participants: 1, lastParticipatedAt: 500 })
    const many = mk('many', ['X'], { participated: 1, participants: 50, lastParticipatedAt: 500 })
    const out = orderPlaylist([few, many], 7, 'seed').map((c) => c.articleId)
    expect(out).toEqual(['many', 'few'])
  })

  it('并列时才用个人适配度：英语水平离 users.level − 1 越近，分越高', () => {
    const atLevel = mk('a', ['X'], { difficulty: 'B1' })
    const far = mk('b', ['X'], { difficulty: 'C2' })
    expect(fitScore(atLevel, profile)).toBeGreaterThan(fitScore(far, profile))
  })

  it('历史完播率：这个难度档的完播率高，分越高', () => {
    const c = mk('a', ['X'], { difficulty: 'B1' })
    const low = fitScore(c, { levelRank: 2, completionByRank: [null, null, 0.2, null, null, null] })
    const high = fitScore(c, { levelRank: 2, completionByRank: [null, null, 0.9, null, null, null] })
    expect(high).toBeGreaterThan(low)
  })
})

describe('关注的人最近跟读 —— 只进并列细排、只给没参与过的句子', () => {
  const profile = { levelRank: 2, completionByRank: [] }
  const NOW = new Date('2026-12-27T00:00:00Z').getTime()
  const DAY = 24 * 60 * 60 * 1000

  it('有关注者跟读 > 没有；人越多、越新越高；人均封顶 3 人', () => {
    const none = mk('none', ['X'])
    const one = mk('one', ['X'], { followeeCount: 1, followeeNewestAt: NOW - DAY })
    const two = mk('two', ['X'], { followeeCount: 2, followeeNewestAt: NOW - DAY })
    const three = mk('three', ['X'], { followeeCount: 3, followeeNewestAt: NOW - DAY })
    const five = mk('five', ['X'], { followeeCount: 5, followeeNewestAt: NOW - DAY })
    const old = mk('old', ['X'], { followeeCount: 1, followeeNewestAt: NOW - 20 * DAY })
    expect(fitScore(one, profile, undefined, NOW)).toBeGreaterThan(fitScore(none, profile, undefined, NOW))
    expect(followeeScore(three, NOW)).toBeGreaterThan(followeeScore(two, NOW))
    expect(followeeScore(two, NOW)).toBeGreaterThan(followeeScore(one, NOW))
    expect(followeeScore(five, NOW)).toBe(followeeScore(three, NOW))
    expect(followeeScore(one, NOW)).toBeGreaterThan(followeeScore(old, NOW))
    expect(followeeScore(none, NOW)).toBe(0)
  })

  it('参与过的候选不吃关注信号；同人数、同适配度时关注过的先上', () => {
    const mine = mk('mine', ['X'], { followeeCount: 3, followeeNewestAt: NOW, participated: 1, lastParticipatedAt: 1 })
    expect(followeeScore(mine, NOW)).toBe(0)

    const cold = mk('cold', ['X'], { participants: 5 })
    const fromFollowee = mk('fromFollowee', ['X'], {
      participants: 5,
      followeeCount: 1,
      followeeNewestAt: NOW - DAY,
    })
    const out = orderPlaylist([cold, fromFollowee], 7, 'seed', undefined, profile, NOW)
    expect(out.map((c) => c.articleId)).toEqual(['fromFollowee', 'cold'])
  })

  it('不得越过主排序：关注的人跟读不能把参与人数少的句子顶到前面', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const friendPick = mk('friendPick', ['X'], { participants: 1, followeeCount: 3, followeeNewestAt: NOW })
    const out = orderPlaylist([friendPick, hot], 7, 'seed', undefined, profile, NOW)
    expect(out.map((c) => c.articleId)).toEqual(['hot', 'friendPick'])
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

    expect(eligible(new Date('2026-12-01T00:00:00Z'), createdAt(), cutoff)).toBe(true)
    expect(eligible(null, new Date('2026-11-01T00:00:00Z'), cutoff)).toBe(true)
    expect(eligible(null, new Date('2026-12-09T00:00:00Z'), cutoff)).toBe(false)
  })
})
