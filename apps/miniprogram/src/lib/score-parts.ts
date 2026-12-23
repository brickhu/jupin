import { formatScore, formatScore5 } from '@jushuo/shared'
import type { ScoreParts } from '@jushuo/shared'

/**
 * 结果页唯一展示口径（2026-12-16 定；2026-12-23 v8 总分 = min(基础分×0.65 + 词均×0.35, 基础分×完整度/100)）：
 *   **韵律 / 精准 / 流利** 三项。
 * 词均进入总分（35%），但不在三项主分里展示；音节均 / pitch 仅诊断，完整度只作分数上限（不再当门槛）。
 * 老成绩没有 standard 时显示「—」，不拿其他分数冒充，也不补 0。
 */
export type PartKey = 'standard' | 'accuracy' | 'fluency'

export const PART_META: { key: PartKey; label: string }[] = [
  { key: 'standard', label: '韵律' },
  { key: 'accuracy', label: '精准' },
  { key: 'fluency', label: '流利' },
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
}

/** 三项主分 → 展示视图。拿不到那一项时显示「—」，绝不能补 0。 */
export function renderParts(p?: ScoreParts | null): DimensionView[] {
  if (!p) return []
  return PART_META.map(({ key, label }) => {
    const v = (p[key] as number | undefined)
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return { key, label, value: '—', precise: '—', pct: 0 }
    }
    return {
      key,
      label,
      value: formatScore(v),
      precise: formatScore5(v),
      pct: Math.max(0, Math.min(100, v)),
    }
  })
}

/** 给三项配一句「所以呢」—— 只说展示层的三项 */
export function partHint(p?: ScoreParts | null): string {
  if (!p || !Number.isFinite(p.accuracy) || !Number.isFinite(p.fluency)) return ''
  const items = [
    { v: p.standard ?? 100, text: '韵律偏低：重音、节奏和语调还不自然' },
    { v: p.accuracy, text: '精准偏低：有几个音素不对，跟着音标单独纠' },
    { v: p.fluency, text: '流利偏低：词与词之间卡顿多，先顺下来再求准' },
  ]
  const worst = items.reduce((a, b) => (b.v < a.v ? b : a))
  return worst.v < 85 ? worst.text : ''
}
