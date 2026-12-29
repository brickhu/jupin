import { WORD_YELLOW_LINE } from '@jushuo/shared'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐⭐ **confirm 态那一行 👍 点评**（prd §7.2）。
 *
 * 稿里的整句：
 * `非常棒，你已经打败80%的读友啦，that,you 等单词的发音还有改善空间，点击单词可查看详情。`
 *
 * ## 口径（纯函数，可单测）
 *
 * 1. **打败百分比** = `(参与人数 − 名次) / 参与人数`，**向下取整**（1/5 ⇒ 80%）；
 *    名次 / 人数缺一个就**不提百分比**（不猜）。
 * 2. **表扬档**：≥80% 非常棒 / 40–80% 不错 / <40% 继续加油。
 * 3. **点名的词**：逐词分 **< 60（WORD_YELLOW_LINE）** 的词，按**句子顺序**最多取 2 个；
 *    没有低于 60 的词 ⇒ 说"每个词都读得很稳"（不硬说"还有改善空间"）。
 * 4. **尾巴**：有逐词结果才带「点击单词可查看详情。」—— 没有逐词结果时点了也没东西。
 *
 * ⚠️ 阈值用 shared 的 `WORD_YELLOW_LINE`（与逐词上色同一处），**不许在这里另写 60**：
 *    改一个漏一个，用户会看到"词是黄的、点评说读得稳"。
 * ⚠️ 点名的词要**去掉标点**（`that,` → `that`）—— 稿里就是 `that,you` 这种写法。
 */

/** 逐词分的一项（`WordScore` 的最小形状；缺字段的项忽略） */
export interface TipWord {
  word?: string
  score?: number
}

export interface TipInput {
  /** 我在这句上的名次（1 起；0 / null = 不知道） */
  rank?: number | null
  /** 这句的参与人数（0 / null = 不知道） */
  participantCount?: number | null
  /** 这一把的逐词分（null / 空 = 没有逐词结果） */
  words?: TipWord[] | null
}

/** 打败百分比（0–100 整数）；名次 / 人数不可信 ⇒ null（**不写 0%**） */
export function beatenPercentOf(rank?: number | null, participantCount?: number | null): number | null {
  const r = Number(rank)
  const n = Number(participantCount)
  if (!Number.isFinite(r) || !Number.isFinite(n) || r <= 0 || n <= 0 || r > n) return null
  const pct = Math.floor(((n - r) / n) * 100)
  return Math.max(0, Math.min(100, pct))
}

/** 表扬档（稿里 80% 是「非常棒」） */
export function praiseOf(pct: number | null): string {
  if (pct === null) return COPY.messages.lib.checkTip.praiseOf
  if (pct >= 80) return COPY.messages.lib.checkTip.praiseOf2
  if (pct >= 40) return COPY.messages.lib.checkTip.praiseOf3
  return COPY.messages.lib.checkTip.praiseOf4
}

/** 去掉词两端的标点（保留词内的连字符 / 撇号） */
function cleanWord(raw: string): string {
  const s = String(raw || '').trim()
  return s.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || s
}

/** 逐词分里真正"有分"的那些（score 必须是数字；0 分也算有分） */
function scoredWordsOf(words?: TipWord[] | null): { word: string; score: number }[] {
  if (!Array.isArray(words)) return []
  const out: { word: string; score: number }[] = []
  for (const w of words) {
    const score = Number(w?.score)
    const word = cleanWord(String(w?.word ?? ''))
    if (!word || !Number.isFinite(score)) continue
    out.push({ word, score })
  }
  return out
}

/**
 * 整行点评。**没有逐词结果 ⇒ 返回空串**（整行不渲染）。
 * 稿里的「点击单词可查看详情」只有在点了确实有东西时才是真话。
 */
export function checkTipOf(input: TipInput): string {
  const scored = scoredWordsOf(input.words)
  if (scored.length === 0) return ''

  const pct = beatenPercentOf(input.rank, input.participantCount)
  const praise = praiseOf(pct)
  const lead = pct === null ? praise : praise + COPY.messages.lib.checkTip.checkTipOf + pct + COPY.messages.lib.checkTip.checkTipOf2

  const weak = scored
    .filter((w) => w.score < WORD_YELLOW_LINE)
    .slice(0, 2)
    .map((w) => w.word)

  const body = weak.length
    ? weak.join(',') + COPY.messages.lib.checkTip.checkTipOf3
    : COPY.messages.lib.checkTip.checkTipOf4

  return lead + '，' + body + COPY.messages.lib.checkTip.checkTipOf5
}
