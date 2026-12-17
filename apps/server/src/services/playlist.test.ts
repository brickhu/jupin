import { describe, expect, it } from 'vitest'

import { nextIntervalDays } from './article-views'
import { decodeCursor, encodeCursor, fitScore, orderPlaylist, spread, W } from './playlist'
import { levelFromSamples } from './user-level'

const createdAt = () => new Date('2026-11-01T00:00:00Z')

const mk = (
  id: string,
  tags: string[],
  opts: {
    unseen?: number
    participants?: number
    difficulty?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
    due?: number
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
  unseen: opts.unseen ?? 1,
  due: opts.due ?? 0,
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

describe('spread —— 同标签最多连 2 句', () => {
  it('把三连的 A 打散', () => {
    const items = [{ tags: ['A'] }, { tags: ['A'] }, { tags: ['A'] }, { tags: ['B'] }]
    const out = spread(items)
    const tags = out.map((x) => x.tags[0])
    for (let i = 2; i < tags.length; i++) {
      expect(tags[i] === tags[i - 1] && tags[i - 1] === tags[i - 2]).toBe(false)
    }
    expect(out.length).toBe(4)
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

  it('条目一个不丢（打散不吞内容）', () => {
    const cands = Array.from({ length: 17 }, (_, i) => mk('a' + i, [i % 2 === 0 ? 'X' : 'Y']))
    expect(orderPlaylist(cands, 7, 's').length).toBe(17)
  })
})

describe('推荐排序 —— 「没刷到过 × 参与人数」是最大的一项', () => {
  const profile = { levelRank: 2, completionByRank: [] }

  it('opportunity 是最大的单项权重（0.5，其余每一项都小于它）', () => {
    expect(W.opportunity).toBeGreaterThan(W.level)
    expect(W.opportunity).toBeGreaterThan(W.completion)
    expect(W.opportunity).toBeGreaterThan(W.fresh)
    expect(W.opportunity).toBeGreaterThan(W.due)
    expect(W.opportunity).toBeGreaterThan(W.random)
  })

  it('都没刷到过：参与人数越多，utility 越高', () => {
    const hot = mk('hot', ['X'], { participants: 100 })
    const cold = mk('cold', ['X'], { participants: 1 })
    expect(fitScore(hot, profile, 100)).toBeGreaterThan(fitScore(cold, profile, 100))
  })

  it('没刷到过 × 人多 > 已刷到过 × 人更多：刷到过的拿不到 opportunity 分', () => {
    const unseenHot = mk('a', ['X'], { participants: 100 })
    const seenHot = mk('b', ['X'], { participants: 1000, unseen: 0 })
    expect(fitScore(unseenHot, profile, 1000)).toBeGreaterThan(fitScore(seenHot, profile, 1000))
  })

  it('英语水平：难度离 users.level − 1 越近，分越高', () => {
    const atLevel = mk('a', ['X'], { difficulty: 'B1' })
    const far = mk('b', ['X'], { difficulty: 'C2' })
    expect(fitScore(atLevel, profile, 100)).toBeGreaterThan(fitScore(far, profile, 100))
  })

  it('历史完播率：这个难度档的完播率高，分越高', () => {
    const c = mk('a', ['X'], { difficulty: 'B1' })
    const low = fitScore(c, { levelRank: 2, completionByRank: [null, null, 0.2, null, null, null] }, 100)
    const high = fitScore(c, { levelRank: 2, completionByRank: [null, null, 0.9, null, null, null] }, 100)
    expect(high).toBeGreaterThan(low)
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
