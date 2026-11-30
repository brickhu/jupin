import { LEVEL_LABEL } from './level'
import type { ArticleLevel } from './types/content'

/**
 * ⭐⭐ **「今天为什么给你这一句」** —— 今日挑战卡上那行小字（prd §7.1）。
 *
 * 口径：**只允许四种**，一句人话、**≤20 字**；不把内部选取规则原文当文案。
 *
 * | why | 文案 |
 * |---|---|
 * | `new` | 「先从 A1 开始」 |
 * | `same-level` | 「这是你熟悉的{难度}」 |
 * | `unread` | 「这句你还没读过」 |
 * | `fallback` | 「{目标档}今天没句子，先读这句{实际档}」 |
 *
 * ⚠️ **为什么放在 shared 的纯函数里**：
 *   ① 文案是产品口径，值得被单测钉住；
 *   ② 服务端算 `why`、端侧只负责画 —— 两处各写一份字符串必然漂移。
 *
 * ⚠️ `same-level` 用的是**实际这一句的难度**（不是我的档位）：兜底换档时两者会不同，
 *    而卡片上同时画着难度 chip —— 两者对不上会让用户看到自相矛盾的两行。
 */
export type TodayReasonWhy = 'new' | 'same-level' | 'unread' | 'fallback'

export interface TodayReasonInput {
  why: TodayReasonWhy
  /** 实际用了哪一档（= 这一句自己的难度） */
  level: ArticleLevel
  /** 我原本的档位（只有 fallback 时会与 level 不同） */
  myLevel: ArticleLevel
}

/**
 * 把 `why` 变成卡片上那句理由（≤20 字）。
 *
 * ⚠️ `fallback` 却在同一个档位（数据不一致）时退回 `same-level` 的文案 ——
 *    那种情况下「A 今天没句子，先读这句 A」是自相矛盾的。
 */
export function todayReasonOf(input: TodayReasonInput): string {
  const same = '这是你熟悉的' + LEVEL_LABEL[input.level]
  switch (input.why) {
    case 'new':
      return '先从 A1 开始'
    case 'unread':
      return '这句你还没读过'
    case 'fallback':
      if (input.level === input.myLevel) return same
      return LEVEL_LABEL[input.myLevel] + '今天没句子，先读这句' + LEVEL_LABEL[input.level]
    case 'same-level':
      return same
  }
  /** ⚠️ 理论上到不了这里（`why` 是四值联合）—— 运行时脏值按"同档"兜底，不编新文案 */
  return same
}
