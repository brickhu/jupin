import { alignWordScores, formatScore, plainWordsOf } from '@jushuo/shared'
import type { ArticleParticipationRow, ParticipationRecord, ScoreParts } from '@jushuo/shared'

import { renderParts } from './score-parts'
import { relTimeText } from './time-text'
import { renderWordColors, wordToneOf, wordVariantOf, type WordToneVariant } from './word-colors'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐ **排行榜 / 最新参与的纯视图映射**（不取数、不调 wx API —— 可以直接单测）。
 *
 * 口径：
 *   · 卡片分数 / 维度条走 `renderParts`（与结果页、最佳战绩同一套「标准 / 精确 / 流利」）；
 *   · 逐词底色走 `renderWordColors`（与结果页、最佳战绩同一套 0–90 十档分值与对齐）；
 *   · 上榜时间取 `reachedAt`（达到最佳分的时刻），不是 `lastAt`；
 *   · 最新参与的时间取 `lastAt`（最近一次已出分 submission 的 createdAt）。
 */

export type DimTone = 'accent' | 'accuracy' | 'fluency'

/** 维度 → score-bar 的 tone。与 score-panel 同一张映射表（按画面色，不是按 key 字面）。 */
const DIM_TONE: Record<string, DimTone> = { standard: 'accent', accuracy: 'fluency', fluency: 'accuracy' }

export interface LeaderboardDimView {
  key: string
  label: string
  value: string
  pct: number
  tone: DimTone
}

export interface SentenceView {
  parts: { lead: string; word: string; trail: string }[]
  variants: string[]
  /** 每个词对齐后的分数（排行榜卡单击时的 toast 用；无词分 ⇒ '—' / ''） */
  wordPoints: WordPointView[]
}

export interface WordPointView {
  /** 0–100 的整数分；没有这个词的评分则是 '—'（不补 0） */
  scoreText: string
  /** 0–90 色阶 variant（提示条 WXML 用字面量映射成 score 色 90% 背景）；没有分数 = '' */
  tone: WordToneVariant | ''
}

export interface LeaderboardCardView {
  participationId: string
  userId: number
  rank: number
  nickname: string
  avatar: string
  scoreText: string
  scoreInt: string
  scoreDec: string
  dims: LeaderboardDimView[]
  parts: SentenceView['parts']
  variants: string[]
  wordPoints: WordPointView[]
  durationMs: number
  timeText: string
  likeCount: number
  liked: boolean
  /** 这条参与的录音是否允许在榜单收听（false 时点击提示未开放，入口仍显示） */
  showRecording: boolean
}

export interface MyStandingView {
  /** 已参与（榜单口径：有已确认的参与） */
  participated: boolean
  /** `你的最佳得分 X，位列第 N` / `你还没有参与这一句` */
  text: string
  /** 主按钮文案：参与挑战 / 重读一次，再次冲榜 */
  ctaText: string
}

/** 三个维度条（没有分数明细 ⇒ [] —— 不补 0，不假装读了 0 分） */
export function leaderboardDimsOf(scoreParts?: ScoreParts | null): LeaderboardDimView[] {
  return renderParts(scoreParts ?? null).map((d) => ({
    key: d.key,
    label: d.label,
    value: d.value,
    pct: Math.round(d.pct),
    tone: DIM_TONE[d.key] ?? 'accent',
  }))
}

/**
 * 每个词对齐后的「分数文字 + 0–90 色阶 variant」（点词提示条用）。
 * ⚠️ 对齐走和逐词底色同一个 `alignWordScores`，不要按下标硬套（引擎会多 / 漏词）。
 */
export function leaderboardWordPointsOf(
  text: string,
  wordScores?: { word: string; score: number }[] | null,
): WordPointView[] {
  const words = plainWordsOf(text ?? '')
  const list = Array.isArray(wordScores) ? wordScores : []
  const align = alignWordScores(text ?? '', list.map((w) => String(w?.word ?? '')))
  return words.map((_, i) => {
    const at = align[i]
    const hit = at === null || at === undefined ? undefined : list[at]
    const score = Number(hit?.score)
    const tone = hit && Number.isFinite(score) ? wordToneOf(score) : null
    if (!hit || !tone) return { scoreText: '—', tone: '' }
    return { scoreText: String(Math.round(score)), tone: tone.variant }
  })
}

/**
 * 原句的逐词块 + 这一位用户的逐词分值底色。
 * `words` 是词表快照（含标点）；逐词分按 `renderWordColors` 的同一套对齐。
 */
export function leaderboardSentenceOf(
  text: string,
  wordScores?: { word: string; score: number }[] | null,
): SentenceView {
  const views = renderWordColors(text ?? '', wordScores ?? [])
  return {
    parts: views.map((w) => ({ lead: '', word: w.text, trail: '' })),
    variants: views.map((w) => wordVariantOf(w.variant)),
    wordPoints: leaderboardWordPointsOf(text ?? '', wordScores),
  }
}

/** 一行参与记录 → 排行榜卡片（`sentence` 已单独算，按行拼 variants；`liked` 来自我的点赞集合） */
export function leaderboardCardOf(
  row: ArticleParticipationRow & { avatarSrc?: string },
  sentence: SentenceView,
  opts: { wordScores?: { word: string; score: number }[] | null; liked?: boolean },
): LeaderboardCardView {
  const scoreText = formatScore(Number(row.bestScore))
  const dot = scoreText.indexOf('.')
  /** ⭐ 逐词底色是「这一行自己的被采纳成绩」的；`sentence.parts` 是全句公共的文本块 */
  const own = opts.wordScores
    ? leaderboardSentenceOf(
        sentence.parts.map((p) => p.word).join(' '),
        opts.wordScores,
      )
    : sentence
  const time = relTimeText(row.reachedAt)
  return {
    participationId: row.participationId,
    userId: Number(row.userId),
    rank: Number(row.rank),
    nickname: row.nickname,
    avatar: row.avatarSrc || '',
    scoreText,
    scoreInt: dot < 0 ? scoreText : scoreText.slice(0, dot),
    scoreDec: dot < 0 ? '' : scoreText.slice(dot),
    dims: leaderboardDimsOf(row.scoreParts),
    parts: sentence.parts,
    variants: own.variants,
    wordPoints: own.wordPoints,
    durationMs: Number(row.bestDurationMs) || 0,
    timeText: time ? time + COPY.messages.lib.leaderboardView.leaderboardCardOf : '',
    likeCount: Number(row.likeCount) || 0,
    liked: opts.liked === true,
    showRecording: row.showRecording !== false,
  }
}

/**
 * 「我的参与状态」。⚠️ 判「已参与」必须看 `bestSubmissionId`：待确认的参与行也可能
 * 被 `/api/user/participation/{articleId}` 读出来（bestScore=0、bestSubmissionId 空），
 * 但那还没有上榜，不能显示成「你的最佳得分 0，位列第 0」。
 */
export function myStandingOf(record: ParticipationRecord | null | undefined): MyStandingView {
  const ok = !!record && !!record.bestSubmissionId
  if (!ok) {
    return { participated: false, text: COPY.messages.lib.leaderboardView.myStandingOfText, ctaText: COPY.messages.common.joinChallenge }
  }
  return {
    participated: true,
    text: COPY.messages.lib.leaderboardView.myStandingOf + formatScore(Number(record.bestScore)) + COPY.messages.lib.leaderboardView.myStandingOf2 + record.rank,
    ctaText: COPY.messages.lib.leaderboardView.myStandingOfCtaText,
  }
}

/**
 * 我的跟读列表的当前卡状态行：`你累计挑战 N 次`。
 * ⚠️ N 用 `attempts`（该句已确认的累计挑战次数，待确认不计）。
 */
export function myChallengeCountTextOf(
  record: Pick<ParticipationRecord, 'attempts'> | null | undefined,
): string {
  const raw = Number(record?.attempts)
  const attempts = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  return (
    COPY.messages.pages.meParticipations.myChallengeCountOf +
    attempts +
    COPY.messages.pages.meParticipations.myChallengeCountOf2
  )
}

/**
 * 我的跟读列表主按钮下方：`累计 N 人跟读`。
 * ⚠️ N 用 `participantCount`（当前句总参与人数，含自己），不是 `attempts`。
 */
export function sentenceReadersTextOf(
  record: Pick<ParticipationRecord, 'participantCount'> | null | undefined,
): string {
  const raw = Number(record?.participantCount)
  const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  return (
    COPY.messages.pages.meParticipations.sentenceReadersOf +
    count +
    COPY.messages.pages.meParticipations.sentenceReadersOf2
  )
}

export interface NewestRowView {
  participationId: string
  userId: number
  avatar: string
  /** `发起第 N 次挑战，最佳战绩 X`（N=attempts，X=bestScore） */
  text: string
  /** 相对时间（按 lastAt） */
  timeText: string
}

/** 最新参与的一行 —— 名次 / 分数 / 次数都是参与记录上的公开值 */
export function newestRowOf(
  row: ArticleParticipationRow & { avatarSrc?: string },
): NewestRowView {
  return {
    participationId: row.participationId,
    userId: Number(row.userId),
    avatar: row.avatarSrc || '',
    text: COPY.messages.lib.leaderboardView.newestRowOf + Number(row.attempts) + COPY.messages.lib.leaderboardView.newestRowOf2 + formatScore(Number(row.bestScore)),
    timeText: relTimeText(row.lastAt),
  }
}
