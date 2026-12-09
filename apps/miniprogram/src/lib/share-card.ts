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
import { BRAND, formatScore, plainWordsOf } from '@jushuo/shared'
import type { ArticleDetail, ParticipationRecord } from '@jushuo/shared'

/**
 * ⭐ 分享卡逐词 token —— **只保留文本**。
 * ⚠️ 用户 2026-12-09：分享图 / 回流弹层都**不再做逐词上色**，
 *    所以这里没有 level / 分数颜色；全部用 theme 文字色。
 */
export interface ShareCardToken {
  text: string
}

export interface ShareCardModel {
  /** 卡片上的昵称（空 = 还没起名，显示占位） */
  nickname: string
  /** 可直接进 canvas 的头像地址（空 = 画占位字） */
  avatarUrl: string
  /** 格式化后的分数（如 89.7） */
  scoreText: string
  /** 原文逐词（只有文本；不再按语气上色） */
  tokens: ShareCardToken[]
  /** 译文（空 = 不画这一行） */
  translation: string
  /** 卡片背景色（= 句子的 theme 背景色，纯色） */
  bg: string
  /** 卡片正文色（= 句子的 theme 前景色） */
  fg: string
  /** 卡片底部两行文案（唯一来源：`BRAND.shareCardFooter`） */
  footer: string[]
  /**
   * ⭐ 这次分享有没有开放语音（ActionSheet 选择）。
   * 画布据此把声波图标画成正常 / 静音态。
   */
  voiceOpen: boolean
  /** 分享的那条参与记录（小程序码里也是它） */
  participationId: string
  articleId: string
  /** 参与用户的 id —— 没有真实头像时画 hash-avatar 的唯一参数 */
  userId: string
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
 * 原文 → 逐词 token。
 * ⚠️ **不再传 wordScores / 不再算颜色**（用户 2026-12-09：去掉逐词上色）。
 *    切词仍走 shared 的 `plainWordsOf`，保证与句子排版一致。
 */
export function shareCardTokensOf(text: string): ShareCardToken[] {
  return plainWordsOf(text).map((token) => ({ text: token }))
}

export interface ShareCardInput {
  record: ParticipationRecord
  nickname?: string | null
  avatarUrl?: string | null
  detail?: ArticleDetail | null
  /** theme（由调用方用 `resolveTheme(detail.theme ?? record.theme, articleId)` 算好） */
  bg: string
  fg: string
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
    tokens: shareCardTokensOf(text),
    translation: String(input.detail?.translation ?? '').trim(),
    bg: input.bg,
    fg: input.fg,
    footer: [...BRAND.shareCardFooter],
    voiceOpen: input.voiceOpen === true,
    participationId: String(record.id ?? ''),
    articleId: String(record.articleId ?? ''),
    userId: String(record.userId ?? ''),
  }
}
