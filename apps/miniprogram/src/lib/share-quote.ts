/**
 * ⭐⭐ **金句分享卡的数据模型**（prd §7.11b）。
 *
 * 只做**纯映射**：句子正文 / 译文 / 封面 ⇒ 画布要的字与色。
 * 与战绩卡（`share-card.ts`）的区别：**不含用户信息与分数**，也没有逐词分值色。
 * 画（canvas）在 `share-card-canvas.ts` 的 `drawQuoteCard`，取数在 `share-quote-run.ts`。
 */
import { BRAND } from '@jushuo/shared'

import { SHARE_CARD_BG, SHARE_CARD_FG } from './share-card'

export interface QuoteCardModel {
  /** 顶部左侧：品牌名（唯一来源 `BRAND.name`） */
  brand: string
  /** 顶部右侧：定位（唯一来源 `BRAND.tagline`） */
  kicker: string
  /** 原文（已折叠空白） */
  text: string
  /** 译文（空 = 不画这一行） */
  translation: string
  bg: string
  fg: string
  /** 句子封面地址（已解析成 canvas 可加载的地址）；空 = 不叠加 */
  coverUrl: string
  /** 底部三行文案（唯一来源 `BRAND.shareCardFooter`） */
  footer: string[]
  articleId: string
}

export interface QuoteCardInput {
  articleId: string
  text: string
  translation?: string | null
  coverUrl?: string | null
}

/** 句子 ⇒ 金句卡模型（纯函数） */
export function quoteCardModelOf(input: QuoteCardInput): QuoteCardModel {
  return {
    brand: BRAND.name,
    kicker: BRAND.tagline,
    text: String(input.text ?? '').replace(/\s+/g, ' ').trim(),
    translation: String(input.translation ?? '').replace(/\s+/g, ' ').trim(),
    bg: SHARE_CARD_BG,
    fg: SHARE_CARD_FG,
    coverUrl: String(input.coverUrl ?? '').trim(),
    footer: [...BRAND.shareCardFooter],
    articleId: String(input.articleId ?? '').trim(),
  }
}
