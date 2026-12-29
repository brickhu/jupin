import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { mergeWeakPoints, weakPointsOf } from './weak-points'

/**
 * ⭐⭐ 守的是**出分 / 确认**两阶段的分工（用户 2026-12-18 定，取代 12-08「出分即算数」）。
 *
 * · **出分只出成绩单**：写 submission + `pending_submission_id`，不改最佳 / 榜单 / 饼干 / 连战；
 * · **确认才提交战果**：写 `confirmed_at` ⇒ 结算并写参与记录、发饼干、
 *   清掉待确认指针，并清理"分值低且已确认"那条的录音。
 * · 确认里的"采纳"决定**明细 / 录音指针**要不要换成这一份：
 *   ① 分 **≥** 已确认前高 ⇒ 采纳；② 分 **<** 前高 ⇒ 保留旧明细；③ `≥` 才算。
 */
describe('薄弱词汇：累计的规则（事实，不是 AI 说的）', () => {
  const ws = (word: string, score: number, dp?: string) => ({ word, score, dp }) as never

  it('⭐ 只收"没读好"的词（与逐词高亮同一根线）', () => {
    expect(weakPointsOf([ws('invent', 60), ws('the', 95)]).map((w) => w.word)).toEqual(['invent'])
  })

  it('⭐⭐ 两次都错同一个词 ⇒ 次数累加、lowest 取更低的', () => {
    const merged = mergeWeakPoints(weakPointsOf([ws('invent', 60)]), weakPointsOf([ws('invent', 40, 'mispronunciation')]))
    expect(merged).toHaveLength(1)
    const first = merged[0]!
    expect(first.count).toBe(2)
    expect(first.lowest).toBe(40)
    expect(first.dp).toBe('mispronunciation')
  })

  it('⭐⭐ 合并**不是覆盖** —— 老词一个字都不许丢', () => {
    const old = weakPointsOf([ws('thorough', 30)])
    const merged = mergeWeakPoints(old, weakPointsOf([ws('invent', 60)]))
    expect(merged.map((w) => w.word).sort()).toEqual(['invent', 'thorough'])
  })

  it('⭐ 排序稳定：次数多的在前（界面要"最该练的"排前面）', () => {
    const merged = mergeWeakPoints(
      [{ word: 'a', count: 1, lowest: 50 }],
      [{ word: 'b', count: 3, lowest: 70 }],
    )
    expect(merged[0]!.word).toBe('b')
  })

  it('⚠️ 脏数据不当成崩溃（wordScores 不是数组 ⇒ 空）', () => {
    expect(weakPointsOf(null)).toEqual([])
    expect(weakPointsOf(undefined)).toEqual([])
  })
})

/** 静态：确认流程必须走"唯一写入方 + 同口径的前高"。
 *  ⚠️ **先剥注释** —— 否则"解释这条规则的注释"会自己触发守门（我在这里栽过两次了）。 */
const CONFIRM = readFileSync(new URL('./confirm.ts', import.meta.url), 'utf-8')
  .split('\n')
  .filter((l) => {
    const t = l.trim()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

describe('确认流程的静态守门', () => {
  it('⭐⭐ 前高必须与"战绩"同一口径（getBestExcluding，不是自己写条件）', () => {
    expect(CONFIRM.includes('getBestExcluding'), '前高没走统一口径').toBe(true)
    /**
     * ⚠️ 唯一允许出现 `isNotNull(confirmedAt)` 的地方是**语音清理**：
     *    未确认的提交录音必须保留（等用户手工确认），这是另一件事，不是"算不算战绩"。
     */
    const beforePurge = CONFIRM.slice(0, CONFIRM.indexOf('async function purgeSupersededAudio'))
    expect(
      /\bisNotNull\(\s*submissions\.confirmedAt\s*\)/.test(beforePurge),
      '在"算不算战绩"的地方自己抄了一份确认条件',
    ).toBe(false)
    expect(
      /isNotNull\(submissions\.confirmedAt\)/.test(CONFIRM),
      '语音清理少了"未确认不清"的条件（会删掉待确认的录音）',
    ).toBe(true)
  })

  it('⭐⭐ 写档案只能走 services/participations.ts 的入口（唯一写入方）', () => {
    expect(CONFIRM.includes('applyConfirmation'), '没走唯一写入方').toBe(true)
    expect(CONFIRM.includes('update(participations)'), '确认流程直接写了 participations 表').toBe(false)
  })

  it('⭐ 确认结果带当前的 getRank 名次 / 人数（排名提示只认服务端口径）', () => {
    expect(CONFIRM).toContain('const currentRank = await getRank(row.articleId, userId, tx)')
    expect(CONFIRM).toContain('rank: currentRank.rank')
    expect(CONFIRM).toContain('participantCount: currentRank.participantCount')
    expect(CONFIRM.lastIndexOf('getRank(row.articleId, userId, tx)')).toBeGreaterThan(
      CONFIRM.indexOf('await syncParticipation('),
    )
  })

  it('⭐ 采纳用 `≥`（等于也采纳，用户定）', () => {
    expect(CONFIRM.includes('score >= previousBest'), '采纳判据不是 ≥').toBe(true)
  })
})
