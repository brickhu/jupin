import { WORD_GREEN_LINE, WORD_RED_LINE, WORD_YELLOW_LINE, formatScore, formatScore5 } from '@jushuo/shared'
import type { ScoreParts } from '@jushuo/shared'

/**
 * ⭐⭐ **四个分项的展示口径** —— 出分面板（`components/score-panel`）与「我的挑战」列表
 *    **共用这一份**。
 *
 * ⚠️⚠️ 为什么必须抽出来：它是「我们自己那套打分」的**唯一**展示口径 ——
 *    总分已经不按引擎那四维等权算了，摆在一起用户对不上（"我准确度 91，为什么总分 85"），
 *    所以界面上给的就是**总分的四个组成部分**（`SubmitResponse.parts`）。
 *    两份各写一遍必然漂：一处改了阈值、另一处没改，用户会看到同一个分数两种颜色。
 */

/**
 * ⭐ 展示的四项（2026-12-10 定，与总分口径一致）：
 *   **发音 / 流利 / 词汇 / 完整**。
 *
 * · 发音 = 引擎 accuracy / 有道 pronunciation；
 * · 流利 = 引擎 fluency；
 * · 词汇 = 所有单词分数之和 / 单词数；
 * · 完整 = 引擎 integrity。
 *
 * ⚠️ 顺序固定，和 `SCORE_WEIGHTS` 一一对应；四项都直接取服务端的 `parts`，
 *    界面不另算一遍（否则用户看到的分项加起来对不上总分）。
 * ⚠️ 老成绩没有 `vocabulary`（历史数据只有四维），那一格显示「—」，**不补 0**。
 */
export type PartKey = 'accuracy' | 'fluency' | 'vocabulary' | 'completeness'

export const PART_META: { key: PartKey; label: string }[] = [
  { key: 'accuracy', label: '发音' },
  { key: 'fluency', label: '流利' },
  { key: 'vocabulary', label: '词汇' },
  { key: 'completeness', label: '完整' },
]

export interface DimensionView {
  key: string
  label: string
  /** 展示用的分数（一位小数；卡片/列表用） */
  value: string
  /** 测试用的原始分（5 位小数；结果页评测明细用） */
  precise: string
  /** 进度条宽度（0–100） */
  pct: number
  /** 数字的颜色类 */
  textCls: string
  /** 进度条的颜色类 */
  barCls: string
}

/**
 * 分项明细 → 展示视图。
 * ⚠️ 拿不到时必须返回空数组让整块不渲染 —— **绝不能补 0**：
 *    界面上出现「完整 0」会被理解成「我一个词都没读」（老成绩没有这个字段）。
 */
export function renderParts(p?: ScoreParts | null): DimensionView[] {
  if (!p) return []
  return PART_META.map(({ key, label }) => {
    const v = (p[key] as number | undefined)
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return {
        key,
        label,
        value: '—',
        precise: '—',
        pct: 0,
        textCls: 'text-page-on_50',
        barCls: 'bg-surface-strong',
      }
    }
    /**
     * 维度条也用四档色（与逐词同一个分数带）：
     *   <40 红 / 40–60 黄 / 60–85 无色 / ≥85 绿
     */
    const textCls = v < WORD_RED_LINE
      ? 'text-error'
      : v < WORD_YELLOW_LINE
        ? 'text-warning'
        : v < WORD_GREEN_LINE
          ? 'text-page-on'
          : 'text-success'
    const barCls = v < WORD_RED_LINE
      ? 'bg-error'
      : v < WORD_YELLOW_LINE
        ? 'bg-warning'
        : v < WORD_GREEN_LINE
          ? 'bg-surface-strong'
          : 'bg-success'
    return {
      key,
      label,
      value: formatScore(v),
      precise: formatScore5(v),
      pct: Math.max(0, Math.min(100, v)),
      textCls,
      barCls,
    }
  })
}

/** 给四个分数配一句「所以呢」—— 说出最拖后腿的那一维 */
export function partHint(p?: ScoreParts | null): string {
  if (!p) return ''
  if (!Number.isFinite(p.accuracy) || !Number.isFinite(p.fluency) || !Number.isFinite(p.completeness)) return ''
  const items = [
    { v: p.accuracy, text: '发音有硬伤：有几个音素不对，跟着音标单独纠' },
    { v: p.vocabulary ?? 100, text: '词汇平均分偏低：有几个词单独读得不够准，先逐词过一遍' },
    { v: p.fluency, text: '流利度偏低：词与词之间卡顿多，先顺下来再求准' },
    { v: p.completeness, text: '这次有漏读或读成了别的词 —— 先把整句读完，再谈发音' },
  ]
  const worst = items.reduce((a, b) => (b.v < a.v ? b : a))
  return worst.v < WORD_GREEN_LINE ? worst.text : ''
}
