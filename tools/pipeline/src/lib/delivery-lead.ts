/**
 * 表达档位 → **TTS 的前置标签**（`[warm, encouraging]` 这种）。
 *
 * ⚠️ 为什么映射放在这里而不是 shared：括号标签是**引擎方言**（fish 的 S2 系列用
 *    `[方括号]`，S1 用 `(圆括号)`）。shared 里的 `ArticleDelivery` 只描述"该怎么说"，
 *    换成别的引擎时只需要换这一张表 —— 档位本身不动，正文也不动。
 *
 * ⚠️ 标签用**英文**：fish 的自然语言标签是英文语料训出来的（官方示例全是
 *    `[whispers sweetly]` / `[laughing nervously]`），中文标签能不能稳定生效没验过。
 *
 * ⚠️⚠️ 三条自制纪律（写在这里，改表的人照做）：
 *    ① **不超过 3 个描述词**：标签越长越容易被当成"要念的内容"或被模型自由发挥；
 *    ② **只描述态度与节奏，不描述音色**（音色是 reference_id 的事）——
 *       否则同一个人会一会儿像播音员、一会儿像说书人，全库声音不可复现；
 *    ③ **不许写表演指令**（大笑 / 耳语 / 尖叫）：用户要照着它练发音，
 *       我们还要拿它的词级时间轴做对齐（见 prd §8.1）。
 */

import { normalizeDelivery, type ArticleDelivery } from '@jushuo/shared'

/**
 * 一档 → 一个前置标签。
 *
 * ⚠️ 措辞刻意保守：它们都只是"这句话该怎么念"，不改变音色、不加速到听不清。
 * ⚠️ 加档 / 改档 = **全库重跑标准音**（缓存键含标签，会真的重新合成）。
 */
export const DELIVERY_LEAD: Record<ArticleDelivery, string> = {
  calm: '[calm, steady pace, clear]',
  warm: '[warm, encouraging]',
  thoughtful: '[thoughtful, measured, slight pauses]',
  firm: '[firm, with conviction]',
  bright: '[bright, lightly energetic]',
  wry: '[wry, understated]',
  awe: '[hushed, slower, sincere]',
}

/**
 * 档位 → 发给引擎的标签前缀。
 *
 * @returns 认得出的档位给 `[...]`；**null / 认不出给 null**（= 不加标签，
 *          合成出来与这一列出现之前完全一样）。
 */
export function leadOfDelivery(delivery: unknown): string | null {
  const d = normalizeDelivery(delivery)
  return d ? DELIVERY_LEAD[d] : null
}
