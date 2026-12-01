/**
 * 标准音的**表达档位**（delivery）—— 「这句话该用哪种态度念」。
 *
 * ⚠️ 为什么是**受控枚举**而不是自由文本标签（2026-12 定，见 prd §8.1）：
 *    标准音是用户要**照着模仿**的示范，它的"声音"必须可评审、可回滚、可 A/B。
 *    自由文本（`[warmly, a bit raspy, like a tired teacher]`）能让同一次输入产出
 *    不可复现的采样 —— 换了写的人，整库声音就变一个样，而没有任何东西会报错。
 *
 * ⚠️ 表达 **≠ 表演**：`calm/warm/...` 描述的是"说话人的态度与节奏"，
 *    不是"演一个角色"。狂喜 / 耳语 / 大笑这类会扭曲元音与重音的念法不在枚举里 ——
 *    用户要拿它练发音，系统还要拿它的词级时间轴做对齐。
 *
 * ⚠️ 值进库（`articles.delivery`），也进正文 JSON（`ArticleContent.delivery`）。
 *    读取时一律走 `normalizeDelivery`：认不出的**返回 null（= 不加标签）**，
 *    绝不补一个默认档位 —— 编出来的情绪比没有情绪更糟（同 normalizeLevel 的口径）。
 *
 * ⚠️ 它**不进公开 API**（ArticleDetail / ArticleCard 都不带）：用户听到就行，
 *    不需要知道我们内部给这句贴了哪一档（也免得有人去挑"为什么这句是 wry"）。
 */

export const ARTICLE_DELIVERIES = [
  'calm',
  'warm',
  'thoughtful',
  'firm',
  'bright',
  'wry',
  'awe',
] as const

export type ArticleDelivery = (typeof ARTICLE_DELIVERIES)[number]

/** 管理台显示的中文名（给人看一眼就知道是哪一档） */
export const DELIVERY_LABEL: Record<ArticleDelivery, string> = {
  calm: '平实',
  warm: '温和鼓励',
  thoughtful: '沉吟',
  firm: '坚定',
  bright: '轻快',
  wry: '略诙谐',
  awe: '抒情收束',
}

/**
 * 一档的**念法**（给 LLM 看的那一句）。
 * ⚠️ 只描述态度与节奏，不描述音色 —— 音色是另一件事（同一批内容用同一种音色）。
 */
export const DELIVERY_HINT: Record<ArticleDelivery, string> = {
  calm: '平实地陈述，语速中等偏慢，句末不拖长',
  warm: '温和、带一点鼓励的笑意，像在对朋友说',
  thoughtful: '像边想边说，重音落在关键词上，句中有短停顿',
  firm: '笃定、有力量，收尾干脆，不喊',
  bright: '轻快明亮，节奏略快，但不赶',
  wry: '略带诙谐的反讽，别演成喜剧',
  awe: '放慢、压住声音，像在说一件值得郑重的话',
}

/** 中文名 → 档位（手改过的 JSON / 表单里可能写的是中文） */
const BY_LABEL = new Map<string, ArticleDelivery>(
  ARTICLE_DELIVERIES.map((d) => [DELIVERY_LABEL[d], d]),
)

const BY_KEY = new Set<string>(ARTICLE_DELIVERIES)

/**
 * 收口成一个合法档位。
 *
 * @returns 认得出就给档位；**认不出（含空）一律 null** —— 调用方据此走"不加标签"，
 *          不要替它猜一个（乱贴情绪会让整库声音不可复现）。
 */
export function normalizeDelivery(v: unknown): ArticleDelivery | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (s === '') return null
  const lower = s.toLowerCase()
  if (BY_KEY.has(lower)) return lower as ArticleDelivery
  return BY_LABEL.get(s) ?? null
}

/** 给管理台的下拉选项（顺序 = 枚举顺序） */
export function deliveryOptions(): Array<{ value: ArticleDelivery; label: string; hint: string }> {
  return ARTICLE_DELIVERIES.map((value) => ({
    value,
    label: DELIVERY_LABEL[value],
    hint: DELIVERY_HINT[value],
  }))
}
