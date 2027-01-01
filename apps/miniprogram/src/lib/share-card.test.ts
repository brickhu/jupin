import { describe, expect, it } from 'vitest'
import type { ParticipationRecord } from '@jushuo/shared'

import { recordTextOf, shareCardModelOf, shareCardTokensOf } from './share-card'

function record(patch: Partial<ParticipationRecord> = {}): ParticipationRecord {
  return {
    id: '0123456789abcdef01234567',
    userId: 7,
    articleId: 'a1b2c3d4e5f60718',
    cookies: 0,
    words: [
      { text: 'one', stress: 0, syllables: [], ipa: '', meaning: '', tip: '' },
      { text: 'two', stress: 0, syllables: [], ipa: '', meaning: '', tip: '' },
      { text: 'three', stress: 0, syllables: [], ipa: '', meaning: '', tip: '' },
    ],
    links: [],
    attempts: 1,
    bestScore: 89.7,
    worstScore: 70,
    rank: 2,
    participantCount: 34,
    lastAt: '2026-12-09T00:00:00.000Z',
    reachedAt: '2026-12-09T00:00:00.000Z',
    likeCount: 0,
    showRecording: true,
    theme: null,
    audio: null,
    scoreParts: null,
    dimensions: null,
    bestSubmissionId: 'sub1',
    bestDurationMs: 0,
    wordScores: null,
    weakPoints: [],
    pendingSubmissionId: null,
    pendingScore: null,
    ...patch,
  }
}

describe('recordTextOf —— 原文的唯一还原口径', () => {
  it('正常行从词表快照拼（快照同时是原文）', () => {
    expect(recordTextOf(record())).toBe('one two three')
  })

  it('⚠️ 快照为空（内容缺口）才用兜底 text', () => {
    expect(recordTextOf(record({ words: [], text: 'fallback sentence' }))).toBe('fallback sentence')
    expect(recordTextOf(record({ words: [], text: '' }), 'detail text')).toBe('detail text')
  })
})

describe('shareCardTokensOf —— 逐词分值色', () => {
  it('没有词分时全部用基础文字色', () => {
    expect(shareCardTokensOf('one two, three.')).toEqual([
      { text: 'one', color: '#111111', scored: false },
      { text: 'two,', color: '#111111', scored: false },
      { text: 'three.', color: '#111111', scored: false },
    ])
  })

  it('⭐ 词分按 0–90 十档取色：39→30、50→50、70→70、90→90', () => {
    expect(shareCardTokensOf('one two three four', [
      { word: 'one', score: 39 },
      { word: 'two', score: 50 },
      { word: 'three', score: 70 },
      { word: 'four', score: 90 },
    ])).toEqual([
      { text: 'one', color: '#F3985F', scored: true },
      { text: 'two', color: '#DADCC5', scored: true },
      { text: 'three', color: '#A2FA3F', scored: true },
      { text: 'four', color: '#34CF00', scored: true },
    ])
  })

  it('⭐ 边界：与页面同一取整（9.99 显示 10 → 10 档）；59.711 显示 60 → 60 档同 65；非有限不铺色', () => {
    expect(shareCardTokensOf('one two three four five six', [
      { word: 'one', score: 5 },
      { word: 'two', score: 9.99 },
      { word: 'three', score: 10 },
      { word: 'four', score: Number.NaN },
      { word: 'five', score: 59.711 },
      { word: 'six', score: 65 },
    ])).toEqual([
      { text: 'one', color: '#E40400', scored: true },
      { text: 'two', color: '#F44431', scored: true },
      { text: 'three', color: '#F44431', scored: true },
      { text: 'four', color: '#111111', scored: false },
      { text: 'five', color: '#D6FA83', scored: true },
      { text: 'six', color: '#D6FA83', scored: true },
    ])
  })

  it('⭐ 原文用弯撇号 I’m、引擎词表用直撇号 i\'m：归一化后照样上色，不丢词', () => {
    const tokens = shareCardTokensOf('I’m grateful.', [
      { word: "i'm", score: 90 },
      { word: 'grateful', score: 30 },
    ])
    expect(tokens).toEqual([
      { text: 'I’m', color: '#34CF00', scored: true },
      { text: 'grateful.', color: '#F3985F', scored: true },
    ])
  })

  it('⭐ 纯标点 token 永不 scored（引擎碰巧给了分也不铺背景）', () => {
    const tokens = shareCardTokensOf('Wait — what?', [
      { word: 'Wait', score: 90 },
      { word: '—', score: 80 },
      { word: 'what', score: 90 },
    ])
    expect(tokens.find((t) => t.text === '—')).toEqual({ text: '—', color: '#111111', scored: false })
  })
})

describe('shareCardModelOf —— 卡片模型', () => {
  it('昵称 / 分数 / 译文 都进模型；战绩卡是 #F5F5F5 纯色（不再带封面）', () => {
    const model = shareCardModelOf({
      record: record(),
      nickname: '  fei  ',
      avatarUrl: 'https://a/x.png',
      detail: { translation: '悲观的人…' } as never,
    })
    expect(model.nickname).toBe('fei')
    expect(model.scoreText).toBe('89.7')
    expect(model.translation).toBe('悲观的人…')
    expect(model.bg).toBe('#F5F5F5')
    expect(model.fg).toBe('#111111')
    expect(model.scoreColor).toBe('#13a200')
    expect(model.dims).toEqual([])
    expect(model.voiceOpen).toBe(false)
    expect(model.participationId).toBe('0123456789abcdef01234567')
  })

  it('昵称为空 ⇒ 占位；头像为空 ⇒ 空串（画布画占位字）', () => {
    const model = shareCardModelOf({
      record: record(),
      nickname: null,
      avatarUrl: null,
    })
    expect(model.nickname).toBe('句拼用户')
    expect(model.avatarUrl).toBe('')
  })

  it('⭐ 底部三个维度：用 scoreParts 算 标准 / 精确 / 流利 的百分比', () => {
    const model = shareCardModelOf({
      record: record({
        scoreParts: { standard: 80.3, accuracy: 90.6, fluency: 70.2 } as never,
      }),
    })
    expect(model.dims.map((d) => d.label)).toEqual(['标准', '精确', '流利'])
    expect(model.dims.map((d) => d.value)).toEqual(['80.3', '90.6', '70.2'])
    expect(model.dims.map((d) => Math.round(d.pct))).toEqual([80, 91, 70])
  })

  it('⭐ 语音开关默认关；显式 true 才进模型', () => {
    expect(shareCardModelOf({ record: record() }).voiceOpen).toBe(false)
    expect(
      shareCardModelOf({ record: record(), voiceOpen: true }).voiceOpen,
    ).toBe(true)
  })
})
