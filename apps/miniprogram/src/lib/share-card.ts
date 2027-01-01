/**
 * ⭐⭐ **战绩分享卡的数据模型**（prd §7.11a）。
 *
 * 只做**纯映射**：参与记录 + 用户资料 + 句子详情 ⇒ 画布要的字 / 颜色 / 分数。
 * 画（canvas）在 `lib/share-card-canvas.ts`，取数在页面 / 控制器 ——
 * 这样"卡片上显示什么"可以单测，而"怎么画"不掺业务判断。
 *
 * ⚠️ 原文来自**参与记录的词表快照**（不是当前句库）：分享的是"当时那一次"，
 *    句子后来改过 / 下架，卡片照样自足。只有快照为空（内容缺口）才退回 `detail.text`。
 */
import { alignWordScores, formatScore, plainWordsOf } from '@jushuo/shared'
import type { ArticleDetail, ParticipationRecord } from '@jushuo/shared'

import { scoreLevelOf } from './score-colors'
import { renderParts } from './score-parts'
import { wordToneOf } from './word-colors'
import { COPY } from '../copy/zh-CN'

/** ⭐ 战绩卡固定视觉：纯色底（用户 2026-12-17 定：去掉封面图）+ 基础文字色 */
export const SHARE_CARD_BG = '#F5F5F5'
export const SHARE_CARD_FG = '#111111'
/** 金句卡仍是旧的 #F1F1F1 底 + 封面叠底（与战绩卡不是同一套背景） */
export const SHARE_QUOTE_BG = '#F1F1F1'

/** 总分四档分值色：镜像 uno.config 的 theme.colors.score 四档（画布拿不到 CSS 变量）；逐词另见 word-colors 的 0–90 十档 */
const COLOR_BAD = '#FF4C4C'
const COLOR_LOW = '#FBCA58'
/** 60–84：与全站 score.normal 同一个色值 */
const COLOR_NORMAL = '#0A7178'
const COLOR_HIGH = '#13a200'
/** 没有词分 / 对不上时的正文色（不是分值色） */
const COLOR_BASE = '#111111'

/** 总分也按同一套分值色 */
export function shareScoreColorOf(score: number): string {
  const level = scoreLevelOf(score)
  if (level === 'high') return COLOR_HIGH
  if (level === 'low') return COLOR_LOW
  if (level === 'bad') return COLOR_BAD
  return COLOR_NORMAL
}

/**
 * ⭐ 分享卡逐词 token —— 文本 + 分值色（画 20% 词块底色用）。
 *   词块色阶 = 词分 0–90 十档（与页面 `WORD_TONES` 同一表，hex 同源）。
 *   无有效词分 = COLOR_BASE 且 scored=false（不画背景）。
 */
export interface ShareCardToken {
  text: string
  /** 该词所在 0–90 刻度的色值：词块背景用它 @20% alpha；正文仍是卡片 fg */
  color: string
  /** true = 这个词有分值色，画 20% 背景块；未评分（无词分 / 非有限分）不画 */
  scored?: boolean
}

/** 底部三个测评维度条的数据（只带这条卡片要的画法字段） */
export interface ShareCardDim {
  key: string
  label: string
  /** 展示用的一位小数分值（与 App 内维度条同一口径，如 '93.4'） */
  value: string
  pct: number
}

export interface ShareCardModel {
  /** 卡片上的昵称（空 = 还没起名，显示占位） */
  nickname: string
  /** 可直接进 canvas 的头像地址（空 = 画占位字） */
  avatarUrl: string
  /** 格式化后的分数（如 89.7） */
  scoreText: string
  /** 总分按四档分值色 */
  scoreColor: string
  /** 原文逐词（文本 + 分值色） */
  tokens: ShareCardToken[]
  /** 译文（空 = 不画这一行） */
  translation: string
  /** 卡片背景色（战绩卡：固定 #F5F5F5 纯色，不叠封面） */
  bg: string
  /** 卡片正文色（固定 #111111） */
  fg: string
  /** 底部总分旁边的三个测评维度分值条（标准 / 精确 / 流利；缺数据 = []） */
  dims: ShareCardDim[]
  /**
   * ⭐ 这次分享有没有开放语音（ActionSheet 选择）。
   * 画布据此把声波图标画成正常 / 静音态。
   */
  voiceOpen: boolean
  /** 分享的那条参与记录（小程序码里也是它） */
  participationId: string
  articleId: string
}

/** 参与记录里"拼回原文"的唯一判据（与列表 / 档案同一条：快照优先，缺口才用 text） */
export function recordTextOf(
  record: Pick<ParticipationRecord, 'words' | 'text'>,
  fallback = '',
): string {
  const words = Array.isArray(record.words) ? record.words : []
  const fromWords = words.map((w) => String(w.text ?? '')).join(' ').trim()
  return fromWords || String(record.text ?? '').trim() || String(fallback ?? '').trim()
}

/**
 * 原文 → 逐词 token（带分值色）。
 * 对齐走 shared 的 `alignWordScores`，颜色走 0–90 十档 `wordToneOf` —— 与页面词块同一套。
 */
export function shareCardTokensOf(
  text: string,
  scored: { word?: string; score: number }[] = [],
): ShareCardToken[] {
  const plain = plainWordsOf(text)
  const align = alignWordScores(text, scored.map((w) => String(w.word ?? '')))
  return plain.map((token, i) => {
    /** 纯标点（— / ...）没有词可评分：永不铺背景，展示时 50% 透明度由画布处理 */
    if (!/[A-Za-z0-9]/.test(token)) return { text: token, color: COLOR_BASE, scored: false }
    const at = align[i]
    const word = at === null || at === undefined ? undefined : scored[at]
    /** 没有词分：单词也要标（基础文字色），纯标点不标 */
    if (!word) return { text: token, color: COLOR_BASE, scored: false }
    const tone = wordToneOf(Number(word.score))
    if (!tone) return { text: token, color: COLOR_BASE, scored: false }
    return { text: token, color: tone.hex, scored: true }
  })
}

export interface ShareCardInput {
  record: ParticipationRecord
  nickname?: string | null
  avatarUrl?: string | null
  detail?: ArticleDetail | null
  /** ⭐ 这次分享有没有开放语音（默认 false；开关暂不做，保留字段给画布画静音态） */
  voiceOpen?: boolean
}

/** 一条参与记录 ⇒ 分享卡模型（纯函数） */
export function shareCardModelOf(input: ShareCardInput): ShareCardModel {
  const { record } = input
  const text = recordTextOf(record, input.detail?.text ?? '')
  return {
    nickname: String(input.nickname ?? '').trim() || COPY.messages.common.appUser,
    avatarUrl: String(input.avatarUrl ?? '').trim(),
    scoreText: formatScore(Number(record.bestScore)),
    scoreColor: shareScoreColorOf(Number(record.bestScore)),
    tokens: shareCardTokensOf(text, record.wordScores ?? []),
    translation: String(input.detail?.translation ?? '').trim(),
    bg: SHARE_CARD_BG,
    fg: SHARE_CARD_FG,
    dims: renderParts(record.scoreParts ?? null).map((d) => ({
      key: d.key,
      label: d.label,
      value: d.value,
      pct: d.pct,
    })),
    voiceOpen: input.voiceOpen === true,
    participationId: String(record.id ?? ''),
    articleId: String(record.articleId ?? ''),
  }
}
