import { describe, expect, it } from 'vitest'
import type { ArticleParticipationRow, ParticipationRecord, ScoreParts } from '@jushuo/shared'

import {
  leaderboardCardOf,
  leaderboardDimsOf,
  leaderboardSentenceOf,
  myChallengeCountTextOf,
  myStandingOf,
  sentenceReadersTextOf,
  newestRowOf,
  type SentenceView,
} from './leaderboard-view'

const ID = 'a'.repeat(24)

function row(over: Partial<ArticleParticipationRow> = {}): ArticleParticipationRow {
  return {
    rank: 1,
    participationId: ID,
    userId: 7,
    nickname: 'fei',
    avatarUrl: null,
    attempts: 3,
    bestScore: 98.5,
    lastAt: new Date().toISOString(),
    reachedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    scoreParts: null,
    wordScores: null,
    bestSubmissionId: 's1',
    bestDurationMs: 23_000,
    likeCount: 23,
    showRecording: true,
    ...over,
  }
}

describe('排行榜卡片视图（leaderboard-view）', () => {
  it('三个维度条：标签 / 值走 renderParts，tone 与确认页同一张映射（标准紫 / 精确橙 / 流利青绿）', () => {
    const parts = {
      standard: 98.7,
      accuracy: 87.6,
      fluency: 33.5,
    } as unknown as ScoreParts
    const dims = leaderboardDimsOf(parts)
    expect(dims.map((d) => d.label)).toEqual(['标准', '精确', '流利'])
    expect(dims.map((d) => d.value)).toEqual(['98.7', '87.6', '33.5'])
    expect(dims.map((d) => d.tone)).toEqual(['accent', 'fluency', 'accuracy'])
    expect(dims.map((d) => d.pct)).toEqual([99, 88, 34])
  })

  it('没有分数明细 ⇒ 维度条为空数组（不补 0、不假装读过）', () => {
    expect(leaderboardDimsOf(null)).toEqual([])
  })

  it('逐词底色：有 wordScores 时按实际词分取 0–90 十档；没有时一律 plain', () => {
    const text = 'Always remember that you are absolutely unique.'
    const plain = leaderboardSentenceOf(text, null)
    expect(plain.parts.map((p) => p.word)).toEqual(text.split(' '))
    expect(plain.variants.every((v) => v === 'plain')).toBe(true)

    const scored = leaderboardSentenceOf(text, [
      { word: 'Always', score: 98 },
      { word: 'remember', score: 30 },
      { word: 'that', score: 70 },
    ])
    expect(scored.variants[0]).toBe('score-90') // 98 → 90 档
    expect(scored.variants[1]).toBe('score-30') // 30 → 30 档
    expect(scored.variants[2]).toBe('score-70') // 70 → 70 档
    expect(scored.variants[3]).toBe('plain')
  })

  it('⭐ 每词对齐的分数文字 + 0–90 色阶 variant（缺分用 —，不补 0）', () => {
    const text = 'Always remember that you are absolutely unique.'
    const scored = leaderboardSentenceOf(text, [
      { word: 'Always', score: 98 },
      { word: 'remember', score: 30 },
      { word: 'that', score: 70 },
    ])
    expect(scored.wordPoints[0]).toEqual({ scoreText: '98', tone: 'score-90' })
    expect(scored.wordPoints[1]).toEqual({ scoreText: '30', tone: 'score-30' })
    expect(scored.wordPoints[2]).toEqual({ scoreText: '70', tone: 'score-70' })
    expect(scored.wordPoints[3]).toEqual({ scoreText: '—', tone: '' })

    const plain = leaderboardSentenceOf(text, null)
    expect(plain.wordPoints.every((p) => p.scoreText === '—' && p.tone === '')).toBe(true)
  })

  it('卡片：分数拆整数 / 小数，上榜时间用 reachedAt 且带「上榜」，保留点赞数与 liked', () => {
    const text = 'Always remember that you are absolutely unique.'
    const sentence: SentenceView = leaderboardSentenceOf(text, null)
    const base = row()
    const card = leaderboardCardOf(
      { ...base, avatarSrc: 'avatar://7' },
      sentence,
      {
        wordScores: [
          { word: 'Always', score: 98 },
          { word: 'remember', score: 30 },
        ],
        liked: true,
      },
    )
    expect(card.scoreInt).toBe('98')
    expect(card.scoreDec).toBe('.5')
    expect(card.timeText.endsWith('上榜')).toBe(true)
    expect(card.likeCount).toBe(23)
    expect(card.liked).toBe(true)
    expect(card.avatar).toBe('avatar://7')
    expect(card.variants[0]).toBe('score-90')
    expect(card.variants[1]).toBe('score-30')
    expect(card.wordPoints[0]?.scoreText).toBe('98')
    expect(card.wordPoints[1]?.tone).toBe('score-30')
    expect(card.dims).toEqual([])
    expect(card.durationMs).toBe(23_000)
  })

  it('「已参与」看 bestSubmissionId：待确认的参与记录不算已参与', () => {
    expect(myStandingOf(null)).toEqual({
      participated: false,
      text: '你还没有参与这一句',
      ctaText: '参与挑战',
    })
    expect(myStandingOf({ bestSubmissionId: '', bestScore: 0, rank: 0 } as ParticipationRecord).participated).toBe(false)
  })

  it('已参与文案是「你的最佳得分X，位列第N」+ 主按钮「重读一次，再次冲榜」', () => {
    const s = myStandingOf({ bestSubmissionId: 's1', bestScore: 88.8, rank: 5 } as ParticipationRecord)
    expect(s.participated).toBe(true)
    expect(s.text).toBe('你的最佳得分88.8，位列第5')
    expect(s.ctaText).toBe('重读一次，再次冲榜')
  })

  it('我的跟读状态行：只展示该句累计挑战次数（attempts），不展示得分 / 名次', () => {
    expect(myChallengeCountTextOf({ attempts: 3 })).toBe('你累计挑战3次')
    expect(myChallengeCountTextOf({ attempts: 1 })).toBe('你累计挑战1次')
    expect(myChallengeCountTextOf({ attempts: 0 })).toBe('你累计挑战0次')
    expect(myChallengeCountTextOf(null)).toBe('你累计挑战0次')
  })

  it('我的跟读主按钮下方：累计 N 人跟读取该句总参与人数 participantCount（含自己）', () => {
    expect(sentenceReadersTextOf({ participantCount: 1 })).toBe('累计1人跟读')
    expect(sentenceReadersTextOf({ participantCount: 12 })).toBe('累计12人跟读')
    expect(sentenceReadersTextOf({ participantCount: 0 })).toBe('累计0人跟读')
    expect(sentenceReadersTextOf(null)).toBe('累计0人跟读')
  })

  it('最新参与一行：发起第 N 次挑战 + 最佳战绩 X（N=attempts，X=bestScore），时间取 lastAt', () => {
    const v = newestRowOf({ ...row({ attempts: 3, bestScore: 98.5 }), avatarSrc: 'avatar://7' })
    expect(v.text).toBe('发起第3次挑战，最佳战绩98.5')
    expect(v.timeText).not.toBe('')
    expect(v.avatar).toBe('avatar://7')
    expect(v.participationId).toBe(ID)
  })
})
