import { formatDuration, formatScore } from '@jushuo/shared'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐⭐ **confirm 态的展示口径**（prd §7.2）—— 对比行 / 大按钮 / 展开的提交信息。
 *
 * 只做"把服务端给的数变成屏幕上那句话"，**不读接口、不碰 wx**：
 * 同一份口径要被 player（confirm 态）与页面（跳转前的判断）共用。
 *
 * 设计稿 `1. pages/index/confirm` 只画了「未破前高」一种；另外两种由用户 2026-12-11 定：
 *
 * | | 对比行 | 按钮 |
 * |---|---|---|
 * | 更新 | `前高 → ✓ 新分`（勾在新分上） | 「超越前高 {Δ} 分，更新最佳战绩」 |
 * | 保留 | `✓ 前高 ← 本次` | 「未破前高，最佳战绩保留」 |
 * | 首次 | 只显示 `✓ 本次` | 「首次挑战，确认最佳战绩」 |
 */

export interface CompareView {
  /** 本次是否**超过**前高（同分算保留 —— 与"采纳 ≥ 前高"是两件事，这里只决定文案） */
  isUpdate: boolean
  /** 没有前高（这一句的第一次有分挑战） */
  firstEver: boolean
  /** 前高（一位小数；首次为空串） */
  prevText: string
  /** 本次（一位小数） */
  scoreText: string
  /** 大按钮文案（点它就是确认） */
  btnText: string
}

/**
 * ⚠️ **差值的写法**：整数不显示 `.0`（用户要的是「超越前高 5 分」，不是「5.0 分」）。
 *    分数本身一律 `formatScore`（一位小数），唯独"差了多少"去尾零。
 */
export function deltaTextOf(v: number): string {
  const r = Math.round(v * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

export function compareViewOf(score: number, previousBest: number | null | undefined): CompareView {
  const prev = previousBest === null || previousBest === undefined ? null : Number(previousBest)
  const hasPrev = prev !== null && Number.isFinite(prev) && prev >= 0
  const isUpdate = hasPrev && score > (prev as number)
  const firstEver = !hasPrev
  const scoreText = formatScore(score)
  const prevText = hasPrev ? formatScore(prev) : ''
  const btnText = firstEver
    ? COPY.messages.lib.checkView.compareViewOf
    : isUpdate
      ? COPY.messages.lib.checkView.compareViewOf2 + deltaTextOf(score - (prev as number)) + COPY.messages.lib.checkView.compareViewOf3
      : COPY.messages.lib.checkView.compareViewOf4
  return { isUpdate, firstEver, prevText, scoreText, btnText }
}

/** 展开面板里的一行（label / value 都已在 TS 里渲染好，组件只摆位置） */
export interface CheckInfoRow {
  label: string
  value: string
}

/** 一次提交的"提交信息"（confirm 卡片展开 / 逐次卡展开共用） */
export interface CheckInfoInput {
  /** 提交时间（ISO） */
  createdAt?: string | null
  /** 评测引擎（'xfyun' / 'youdao' / 'mock' / null） */
  engine?: string | null
  /** 这是这一句的第几次（可选） */
  attempts?: number | null
  /** 录音时长（毫秒） */
  durationMs?: number | null
}

/** 本地时间 `YYYY-MM-DD HH:mm`（**不用 `toLocaleString`**：不同基础库格式不一致） */
export function formatSubmittedAt(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => (n < 10 ? '0' : '') + n
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

/** 引擎 → 人话（不显示 xfyun / youdao 这种内部代号） */
export function engineLabelOf(engine: string | null | undefined): string {
  if (engine === 'youdao') return COPY.messages.lib.checkView.engineLabelOf
  if (engine === 'xfyun') return COPY.messages.lib.checkView.engineLabelOf2
  if (engine === 'mock') return COPY.messages.lib.checkView.engineLabelOf3
  return ''
}

/**
 * 提交信息 → 展示行。**空的直接不出现**（不摆「—」占位）：
 * 老数据没有引擎 / 时长，摆一排「—」只会让人以为数据坏了。
 */
export function checkInfoRowsOf(input: CheckInfoInput): CheckInfoRow[] {
  const rows: CheckInfoRow[] = []
  const at = formatSubmittedAt(input.createdAt)
  if (at) rows.push({ label: COPY.messages.lib.checkView.checkInfoRowsOfLabel, value: at })
  const engine = engineLabelOf(input.engine)
  if (engine) rows.push({ label: COPY.messages.lib.checkView.checkInfoRowsOfLabel2, value: engine })
  const n = Number(input.attempts)
  if (Number.isFinite(n) && n > 0) rows.push({ label: COPY.messages.lib.checkView.checkInfoRowsOfLabel3, value: COPY.messages.common.ordinalPrefixSpace + Math.round(n) + COPY.messages.lib.checkView.checkInfoRowsOf })
  const dur = formatDuration(Number(input.durationMs) || 0)
  if (dur) rows.push({ label: COPY.messages.lib.checkView.checkInfoRowsOfLabel4, value: dur })
  return rows
}

/**
 * ⭐ 「最佳战绩」页那一行：`累计挑战3次，最高得分从第2次挑战中产生`（设计稿原文）。
 *
 * @param attempts 有分的次数（= 逐次列表条数）
 * @param bestSeq  被采纳那份在**有分列表**里的序号（旧→新从 1）；null = 对不上
 *
 * ⚠️ 只有 1 次 / 对不上序号时**只说次数**，不编"从第 1 次产生"那种废话。
 */
export function bestSubtitleOf(attempts: number, bestSeq: number | null): string {
  const n = Math.max(0, Math.round(Number(attempts) || 0))
  if (n <= 0) return ''
  const seq = Number(bestSeq)
  if (n <= 1 || !Number.isFinite(seq) || seq < 1 || seq > n) return COPY.messages.common.totalChallenges + n + COPY.messages.lib.checkView.bestSubtitleOf
  return COPY.messages.common.totalChallenges + n + COPY.messages.lib.checkView.bestSubtitleOf2 + Math.round(seq) + COPY.messages.lib.checkView.bestSubtitleOf3
}

/** ⭐ 「位列第 R，共 M 人参与」（设计稿原文）；名次 / 人数不可信 ⇒ 空串 */
export function bestRankTextOf(rank?: number | null, participantCount?: number | null): string {
  const r = Number(rank)
  const m = Number(participantCount)
  if (!Number.isFinite(r) || !Number.isFinite(m) || r <= 0 || m <= 0) return ''
  return COPY.messages.common.rankedPrefix + Math.round(r) + COPY.messages.lib.checkView.bestRankTextOf + Math.round(m) + COPY.messages.lib.checkView.bestRankTextOf2
}
