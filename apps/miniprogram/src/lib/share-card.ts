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
import { BRAND, alignWordScores, formatScore, plainWordsOf, wordLevel } from '@jushuo/shared'
import type { ArticleDetail, ParticipationRecord } from '@jushuo/shared'

/** 逐词语气：'' = 正常墨色 / 'good' = 读得好（绿）/ 'warn' = 待练习（橙） */
export type ShareCardWordLevel = '' | 'good' | 'warn'

export interface ShareCardToken {
  text: string
  level: ShareCardWordLevel
}

export interface ShareCardModel {
  /** 卡片上的昵称（空 = 还没起名，显示占位） */
  nickname: string
  /** 可直接进 canvas 的头像地址（空 = 画占位字） */
  avatarUrl: string
  /** 格式化后的分数（如 89.7） */
  scoreText: string
  /** 原文逐词 + 语气（画布按语气上色） */
  tokens: ShareCardToken[]
  /** 译文（空 = 不画这一行） */
  translation: string
  /** 卡片渐变起始色（= 句子的 theme 背景色） */
  bg: string
  /** 卡片正文色（= 句子的 theme 前景色） */
  fg: string
  /** 卡片底部两行文案（唯一来源：`BRAND.shareCardFooter`） */
  footer: string[]
  /**
   * ⭐ 这次分享有没有开放语音（默认 false）。
   * 画布据此把声波图标画成正常 / 静音态（分享语音开关暂不做，当前恒为静音）。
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
 * 逐词上色（与结果页 / pb 态完全同一套判据：`renderWordColors` 的纯映射）。
 * ⚠️ `bad` 是**橙**不是红：读得不够准是"去练这个"，不是"你错了"。
 */
export function shareCardTokensOf(
  text: string,
  wordScores: ParticipationRecord['wordScores'],
): ShareCardToken[] {
  const scored = Array.isArray(wordScores)
    ? (wordScores as { word?: string; score: number; dp?: string }[])
    : []
  const align = alignWordScores(text, scored.map((w) => w.word ?? ''))
  return plainWordsOf(text).map((token, i) => {
    const at = align[i]
    const hit = at === null || at === undefined ? undefined : scored[at]
    const level = hit ? wordLevel(hit.score, hit.dp) : ''
    return {
      text: token,
      level: level === 'ok' ? 'good' : level === 'bad' ? 'warn' : '',
    }
  })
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
    tokens: shareCardTokensOf(text, record.wordScores),
    translation: String(input.detail?.translation ?? '').trim(),
    bg: input.bg,
    fg: input.fg,
    footer: [...BRAND.shareCardFooter],
    voiceOpen: input.voiceOpen === true,
    participationId: String(record.id ?? ''),
    articleId: String(record.articleId ?? ''),
  }
}
