import { WORD_GREEN_LINE, WORD_RED_LINE, formatScore } from '@jushuo/shared'
import type { ScoreParts } from '@jushuo/shared'

/**
 * ⭐⭐ **五个分项的展示口径** —— 出分面板（`components/score-panel`）与「我的挑战」列表
 *    **共用这一份**。
 *
 * ⚠️⚠️ 为什么必须抽出来：它是「我们自己那套打分」的**唯一**展示口径 ——
 *    总分已经不按引擎那四维等权算了，摆在一起用户对不上（"我准确度 91，为什么总分 85"），
 *    所以界面上给的就是**总分的五个组成部分**（`SubmitResponse.parts`）。
 *    两份各写一遍必然漂：一处改了阈值、另一处没改，用户会看到同一个分数两种颜色。
 */

/**
 * ⭐ 展示的四项（用户 2026-12-02 定：**不要「咬字」那一项**）。
 *    ⚠️ 算分内部仍是五项（咬字/weakness 参与总分），但界面只给四项：
 *       **发音 = accuracy 与 weakness 按权重合成**（0.55 / 0.45），
 *       所以「发音」这一条既反映硬错，也反映"多数词读得怎么样"。
 */
export type PartKey = 'accuracy' | 'prosody' | 'fluency' | 'completeness'

/**
 * ⭐ **四个维度（2026-12-04 定：直接取引擎的四维，按行业权重累计）**
 *
 *   准确 = accuracy_score   每个词读得准不准
 *   语调 = standard_score   重音 / 连读 / 语调
 *   流利 = fluency_score    是否一气呵成
 *   完整 = integrity_score  读全了没有
 *
 * ⚠️ 顺序固定，**第四项不再随数据换**（以前有 `wordCorrect` 就换成「读准」，
 *    导致同一屏老记录显示「完整」、新记录显示「读准」—— 两种语义并存）。
 * ⚠️ 「准确」也不再和「短板」合成：短板那一套（最差词 / 绿词率）只进诊断，不进分。
 */
export const PART_META: { key: PartKey; label: string }[] = [
  { key: 'accuracy', label: '准确' },
  { key: 'prosody', label: '语调' },
  { key: 'fluency', label: '流利' },
  { key: 'completeness', label: '完整' },
]

export interface DimensionView {
  key: string
  label: string
  /** 展示用的分数（一位小数） */
  value: string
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
    const v = p[key] as number
    const level = v < WORD_RED_LINE ? 'bad' : v < WORD_GREEN_LINE ? 'warn' : 'ok'
    return {
      key,
      label,
      value: formatScore(v),
      pct: Math.max(0, Math.min(100, v)),
      textCls: 'text-' + level,
      barCls: 'bg-' + level,
    }
  })
}

/** 给四个分数配一句「所以呢」—— 说出最拖后腿的那一维 */
export function partHint(p?: ScoreParts | null): string {
  if (!p) return ''
  const items = [
    { v: p.accuracy, text: '发音有硬伤：有几个音素不对，跟着音标单独纠' },
    { v: p.prosody, text: '语调偏平：重音和升降调还没出来，听着像在念字' },
    { v: p.fluency, text: '流利度偏低：词与词之间卡顿多，先顺下来再求准' },
    { v: p.completeness, text: '这次有漏读或读成了别的词 —— 先把整句读完，再谈发音' },
  ]
  const worst = items.reduce((a, b) => (b.v < a.v ? b : a))
  return worst.v < WORD_GREEN_LINE ? worst.text : ''
}
