import {
  alignWordScores,
  plainWordsOf,
  type ArticleWordItem,
  type WordPhoneDetail,
  type WordScore,
  type WordSyllableDetail,
} from '@jushuo/shared'

import { wordToneOf } from './word-colors'

/**
 * ⭐ **词级评分明细**（确认页 / 最佳战绩页共用的数据层）。
 *
 * 两页拿到的源数据不同：
 *   · 确认页：这一把的 `SubmitResponse.words`（`WordScore[]`）；
 *   · 最佳战绩页：参与记录 `wordScores`（= 被采纳那份的 `WordScore[]`）。
 * 但画出来的都是「这个词读得怎么样」——所以对齐（`alignWordScores`）、
 * 分值档位（`wordToneOf` 的 0–90 十档）、错法文案都在这里算一次，两个页面 + 抽屉组件不各写一份。
 *
 * ⚠️ 引擎词表可能多/少词：不能按下标硬套，必须走 `alignWordScores`。
 * ⚠️ 对不上 / 老数据没有逐词结果 ⇒ 该词 `score = -1`（界面显示「—」），不许猜分。
 */

/** 错法代号 → 给人看的文案（与旧 confirm 逐词抽屉同一套） */
const DP_LABEL: Record<string, string> = {
  normal: '发音正常',
  omission: '漏读',
  insertion: '多读',
  repetition: '重复读',
  mispronunciation: '发音不准',
}

export function dpLabelOf(dp: string): string {
  if (!dp) return ''
  return DP_LABEL[dp] ?? dp
}

/** 抽屉要展示的原始事实（页面从一份评分结果里拼出来，组件再转成展示视图） */
export interface WordScoreDetail {
  word: string
  ipa: string
  /** 这句里该词的重音：重读 / 普通 / 弱读；没有内容词表时为空 */
  stress: string
  /** 0–100 的整数分；-1 = 没有这一词的评分 */
  score: number
  dp: string
  startMs: number
  endMs: number
  badPhones: string[]
  sylls: WordSyllableDetail[]
  phones: WordPhoneDetail[]
}

export interface WordScoreSyllableView {
  text: string
  scoreText: string
  bad: boolean
}

export interface WordScorePhoneView {
  text: string
  bad: boolean
  scoreText: string
  judgeText: string
  detailText: string
  gwppText: string
}

/** 抽屉直接渲染的视图（所有展示文案 / 颜色类都预先算好，WXML 里不做判断） */
export interface WordScoreView {
  word: string
  ipa: string
  stress: string
  score: number
  scoreText: string
  /** `text-score-0..90`：与逐词背景同一套 0–90 词分色阶（0 档不是“坏”四档） */
  scoreClass: string
  dpLabel: string
  badPhones: string[]
  sylls: WordScoreSyllableView[]
  phones: WordScorePhoneView[]
  phoneMode: 'youdao' | 'xfyun'
  phoneTitle: string
}

function stressLabelOf(v: unknown): string {
  const n = Number(v)
  if (n === 1) return '重读'
  if (n === -1) return '弱读'
  if (n === 0) return '普通'
  return ''
}

/** 一个词 + 它的评分 + 这句的词表元信息 → 抽屉数据 */
export function wordScoreDetailOf(
  word: string,
  hit: WordScore | null | undefined,
  meta?: Pick<ArticleWordItem, 'ipa' | 'stress'> | null,
): WordScoreDetail {
  const raw = hit ? Number(hit.score) : NaN
  return {
    word,
    ipa: String(meta?.ipa || hit?.ipa || ''),
    stress: stressLabelOf(meta?.stress),
    score: Number.isFinite(raw) ? Math.round(raw) : -1,
    dp: String(hit?.dp ?? ''),
    startMs: Number(hit?.startMs ?? 0) || 0,
    endMs: Number(hit?.endMs ?? 0) || 0,
    badPhones: Array.isArray(hit?.badPhones) ? hit.badPhones.map((x) => String(x)) : [],
    sylls: Array.isArray(hit?.sylls) ? hit.sylls : [],
    phones: Array.isArray(hit?.phones) ? hit.phones : [],
  }
}

/** 没有这一词的评分（老数据 / mock / 对齐不上）时的空明细 */
export function emptyWordScoreDetail(word: string): WordScoreDetail {
  return wordScoreDetailOf(String(word ?? ''), null, null)
}

/**
 * 整句逐词明细：按原文词序返回，与 `plainWordsOf(text)` 同下标。
 *
 * @param articleWords 这句的 ArticleWordItem[]（ipa / stress 等展示元信息）；老快照可缺
 */
export function wordScoreDetailsOf(
  text: string,
  scored: readonly WordScore[] | null | undefined,
  articleWords?: readonly ArticleWordItem[] | null,
): WordScoreDetail[] {
  const words = plainWordsOf(text)
  const list = Array.isArray(scored) ? scored : []
  const align = alignWordScores(text, list.map((w) => String(w.word ?? '')))
  return words.map((w, i) => {
    const at = align[i]
    const hit = at === null || at === undefined ? null : list[at]
    return wordScoreDetailOf(w, hit, articleWords?.[i] ?? null)
  })
}

function hasYoudaoPhones(phones: WordPhoneDetail[]): boolean {
  return phones.some((p) => p.judge !== undefined || p.score !== undefined)
}

/** 原始明细 → 可渲染的视图（分数文案 / 分值色 / 音节行 / 音素行 / 音素标题） */
export function wordScoreViewOf(detail: WordScoreDetail | null | undefined): WordScoreView {
  const d = detail ?? emptyWordScoreDetail('')
  const hasScore = d.score >= 0
  const youdao = hasYoudaoPhones(d.phones)
  return {
    word: d.word,
    ipa: d.ipa,
    stress: d.stress,
    score: d.score,
    scoreText: hasScore ? String(d.score) : '—',
    scoreClass: hasScore ? (wordToneOf(d.score)?.textClass ?? '') : '',
    dpLabel: hasScore ? dpLabelOf(d.dp) : '没有这一词的评分',
    badPhones: d.badPhones,
    sylls: d.sylls.map((s) => ({
      text: s.text,
      scoreText: String(Math.round(Number(s.score))),
      bad: Number(s.err) !== 0,
    })),
    phones: d.phones.map((p) => {
      if (youdao) {
        const detailText = [
          p.calibration ? '读成 /' + p.calibration + '/' : '',
          p.prominence !== undefined ? '重音 ' + Number(p.prominence).toFixed(2) : '',
          p.stressRef !== undefined ? '参考重音 ' + (p.stressRef ? '是' : '否') : '',
          p.stressDetect !== undefined ? '实际重音 ' + (p.stressDetect ? '是' : '否') : '',
          p.startMs !== undefined && p.endMs !== undefined ? p.startMs + '–' + p.endMs + 'ms' : '',
        ]
          .filter(Boolean)
          .join(' · ')
        return {
          text: p.text,
          bad: p.judge === false,
          scoreText: p.score !== undefined ? String(Math.round(Number(p.score))) : '',
          judgeText: p.judge === false ? '✗' : '✓',
          detailText,
          gwppText: '',
        }
      }
      const g = p.gwpp ?? 0
      return {
        text: p.text,
        bad: g < -4,
        scoreText: '',
        judgeText: '',
        detailText: '',
        gwppText: g.toFixed(1),
      }
    }),
    phoneMode: youdao ? 'youdao' : 'xfyun',
    phoneTitle: youdao
      ? '音素（分数 / 对错 / 读成 / 重音 / 时间）'
      : '音素（讯飞音标，括号内为 gwpp，低于 -4 判读错）',
  }
}
