/**
 * ⭐⭐ **金句分享卡的数据模型**（prd §7.11b）。
 *
 * 只做**纯映射**：句子正文 / 译文 / 封面 + 分享时间 ⇒ 画布要的字与色。
 * 与战绩卡（`share-card.ts`）的区别：**不含用户信息与分数**，也没有逐词分值色。
 * 画（canvas）在 `share-card-canvas.ts` 的 `drawQuoteCard`，取数在 `share-quote-run.ts`。
 */
import { APP_TZ_OFFSET_MINUTES, BRAND } from '@jushuo/shared'

import { SHARE_CARD_FG, SHARE_QUOTE_BG } from './share-card'
import { COPY } from '../copy/zh-CN'

export interface QuoteCardModel {
  /** 顶部分享时间：`N年N月N日 NN:NN`（应用时区，见 `shareTimeTextOf`） */
  timeText: string
  /** 原文（已折叠空白） */
  text: string
  /** 译文（空 = 不画这一行） */
  translation: string
  bg: string
  fg: string
  /** 句子封面地址（已解析成 canvas 可加载的地址）；空 = 不叠加 */
  coverUrl: string
  /** 底部两行文案（唯一来源 `BRAND.shareCardFooter`） */
  footer: string[]
  articleId: string
}

export interface QuoteCardInput {
  articleId: string
  text: string
  translation?: string | null
  coverUrl?: string | null
  /** 分享时刻（默认现在）；测试可注入 */
  now?: Date
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

/**
 * 分享时间文案：`2026年12月14日 18:02`。
 *
 * ⚠️ 用**应用时区**换算（与「今天算哪一天」同一套偏移），不用手机本地时区：
 *    卡片是要发出去的，同一个时刻在任何设备上必须显示成同一个时间。
 */
export function shareTimeTextOf(
  now: Date = new Date(),
  offsetMinutes: number = APP_TZ_OFFSET_MINUTES,
): string {
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000)
  return (
    shifted.getUTCFullYear() +
    COPY.messages.common.year +
    (shifted.getUTCMonth() + 1) +
    COPY.messages.common.month +
    shifted.getUTCDate() +
    COPY.messages.common.daySpace +
    pad2(shifted.getUTCHours()) +
    ':' +
    pad2(shifted.getUTCMinutes())
  )
}

/** 句子 ⇒ 金句卡模型（纯函数） */
export function quoteCardModelOf(input: QuoteCardInput): QuoteCardModel {
  return {
    timeText: shareTimeTextOf(input.now),
    text: String(input.text ?? '').replace(/\s+/g, ' ').trim(),
    translation: String(input.translation ?? '').replace(/\s+/g, ' ').trim(),
    bg: SHARE_QUOTE_BG,
    fg: SHARE_CARD_FG,
    coverUrl: String(input.coverUrl ?? '').trim(),
    footer: [...BRAND.shareCardFooter],
    articleId: String(input.articleId ?? '').trim(),
  }
}
