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

describe('shareCardTokensOf —— 逐词上色（good / warn / 墨色）', () => {
  it('按 wordLevel 映射：≥85 绿、<60 橙、中间不上色', () => {
    const tokens = shareCardTokensOf('one two three', [
      { word: 'one', score: 90, dp: 'normal', startMs: 0, endMs: 100 },
      { word: 'two', score: 50, dp: 'normal', startMs: 100, endMs: 200 },
      { word: 'three', score: 70, dp: 'normal', startMs: 200, endMs: 300 },
    ])
    expect(tokens.map((t) => t.level)).toEqual(['good', 'warn', ''])
  })

  it('对齐不上（漏读 / 老成绩没有逐词）⇒ 不上色，不猜', () => {
    const tokens = shareCardTokensOf('one two three', [{ word: 'one', score: 90, dp: 'normal', startMs: 0, endMs: 100 }])
    expect(tokens.map((t) => t.level)).toEqual(['good', '', ''])
    expect(shareCardTokensOf('one two', null).map((t) => t.level)).toEqual(['', ''])
  })
})

describe('shareCardModelOf —— 卡片模型', () => {
  it('昵称 / 分数 / 译文 / theme 都进模型', () => {
    const model = shareCardModelOf({
      record: record(),
      nickname: '  fei  ',
      avatarUrl: 'https://a/x.png',
      detail: { translation: '悲观的人…' } as never,
      bg: '#ffe8cc',
      fg: '#2b132c',
    })
    expect(model.nickname).toBe('fei')
    expect(model.scoreText).toBe('89.7')
    expect(model.translation).toBe('悲观的人…')
    expect(model.bg).toBe('#ffe8cc')
    expect(model.fg).toBe('#2b132c')
    expect(model.footer).toEqual(['朗读英文励志短句，', '口语测评，挑战上榜'])
    expect(model.voiceOpen).toBe(false)
    expect(model.participationId).toBe('0123456789abcdef01234567')
  })

  it('昵称为空 ⇒ 占位；头像为空 ⇒ 空串（画布画占位字）', () => {
    const model = shareCardModelOf({
      record: record(),
      nickname: null,
      avatarUrl: null,
      bg: '#fff',
      fg: '#111',
    })
    expect(model.nickname).toBe('句拼用户')
    expect(model.avatarUrl).toBe('')
  })

  it('⭐ 语音开关默认关；显式 true 才进模型', () => {
    expect(shareCardModelOf({ record: record(), bg: '#fff', fg: '#111' }).voiceOpen).toBe(false)
    expect(
      shareCardModelOf({ record: record(), bg: '#fff', fg: '#111', voiceOpen: true }).voiceOpen,
    ).toBe(true)
  })
})
