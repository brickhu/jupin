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
import { BRAND, alignWordScores, formatScore, plainWordsOf } from '@jushuo/shared'
import type { ArticleDetail, ParticipationRecord } from '@jushuo/shared'

import { scoreLevelOf } from './score-colors'

/** ⭐ 分享卡固定视觉：底色 / 基础文字色（用户 2026-12-10 定） */
export const SHARE_CARD_BG = '#F1F1F1'
export const SHARE_CARD_FG = '#290E2A'

/** 统一的四档分值色：镜像 uno.config 的 theme.colors.score（画布拿不到 CSS 变量） */
const COLOR_BAD = '#FF4C4C'
const COLOR_LOW = '#FBCA58'
/** 60–84：与全站 score.normal 同一个色值 */
const COLOR_NORMAL = '#0A7178'
const COLOR_HIGH = '#13a200'
/** 没有词分 / 对不上时的正文色（不是分值色） */
const COLOR_BASE = '#171217'

/** 总分也按同一套分值色 */
export function shareScoreColorOf(score: number): string {
  const level = scoreLevelOf(score)
  if (level === 'high') return COLOR_HIGH
  if (level === 'low') return COLOR_LOW
  if (level === 'bad') return COLOR_BAD
  return COLOR_NORMAL
}

/**
 * ⭐ 分享卡逐词 token —— 文本 + 分值色。
 *   无色 = SHARE_CARD_FG；红/黄/绿与全站逐词上色一致。
 */
export interface ShareCardToken {
  text: string
  /** 分值色：画在词块下划线上（正文仍用卡片 fg） */
  color: string
  /** true = 这个词有分值色，画一条彩色下划线；normal / 标点不画 */
  underline?: boolean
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
  /** 卡片背景色（固定 #F1F1F1） */
  bg: string
  /** 卡片正文色（固定 #290E2A） */
  fg: string
  /** 句子封面地址（已解析成 canvas 可加载的地址）；空 = 不叠加 */
  coverUrl: string
  /** 卡片底部三行文案（唯一来源：`BRAND.shareCardFooter`） */
  footer: string[]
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
 * 对齐走 shared 的 `alignWordScores`，颜色走 `wordLevel` —— 与结果页 / 列表同一套。
 */
export function shareCardTokensOf(
  text: string,
  scored: { word?: string; score: number }[] = [],
): ShareCardToken[] {
  const plain = plainWordsOf(text)
  const align = alignWordScores(text, scored.map((w) => String(w.word ?? '')))
  return plain.map((token, i) => {
    const at = align[i]
    const word = at === null || at === undefined ? undefined : scored[at]
    /** 没有词分：单词也要标（基础文字色），纯标点不标 */
    if (!word) return { text: token, color: COLOR_BASE, underline: /[A-Za-z0-9]/.test(token) }
    const level = scoreLevelOf(word.score)
    if (level === 'high') return { text: token, color: COLOR_HIGH, underline: true }
    if (level === 'low') return { text: token, color: COLOR_LOW, underline: true }
    if (level === 'bad') return { text: token, color: COLOR_BAD, underline: true }
    /** normal 也要标：下划线用 score.normal 的颜色，不是不画 */
    return { text: token, color: COLOR_NORMAL, underline: true }
  })
}

export interface ShareCardInput {
  record: ParticipationRecord
  nickname?: string | null
  avatarUrl?: string | null
  detail?: ArticleDetail | null
  /** 已解析的句子封面地址（cloud:// 已换成临时 URL；空 = 不叠加） */
  coverUrl?: string
  /** ⭐ 这次分享有没有开放语音（默认 false；开关暂不做，保留字段给画布画静音态） */
  voiceOpen?: boolean
}

/** 一条参与记录 ⇒ 分享卡模型（纯函数） */
export function shareCardModelOf(input: ShareCardInput): ShareCardModel {
  const { record } = input
  const text = recordTextOf(record, input.detail?.text ?? '')
  return {
    nickname: String(input.nickname ?? '').trim() || '句拼用户',
    avatarUrl: String(input.avatarUrl ?? '').trim(),
    scoreText: formatScore(Number(record.bestScore)),
    scoreColor: shareScoreColorOf(Number(record.bestScore)),
    tokens: shareCardTokensOf(text, record.wordScores ?? []),
    translation: String(input.detail?.translation ?? '').trim(),
    bg: SHARE_CARD_BG,
    fg: SHARE_CARD_FG,
    coverUrl: String(input.coverUrl ?? '').trim(),
    footer: [...BRAND.shareCardFooter],
    voiceOpen: input.voiceOpen === true,
    participationId: String(record.id ?? ''),
    articleId: String(record.articleId ?? ''),
  }
}
