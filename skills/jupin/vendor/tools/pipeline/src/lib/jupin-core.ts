/**
 * ⭐ jupin skill 的纯逻辑：候选标准化 / 用户选择解析 / Markdown 表格。
 *
 * 这里不碰 TTS、LLM、磁盘 —— 纯函数单独测；
 * 真正的取值与生成在 `tools/pipeline/src/jupin-cli.ts`。
 */

import {
  MAX_ARTICLE_WORDS,
  articleIdOf,
  isArticleKnowledge,
  plainWordsOf,
  readingForLinks,
  splitAttribution,
  validateArticleKnowledge,
  validateArticleStudy,
} from '@jushuo/shared'
import type { ArticleLevel, ArticleStudy, ArticleTips } from '@jushuo/shared'

import type { ArticleCandidate } from './article-meta'
import { buildWordInfo } from './word-info'

/**
 * 给用户确认的一条候选 —— 在 ArticleCandidate 基础上多出
 * 表格编号 / 内容 id / 是否已在待发布（同一个 id 不重复生成）。
 */
export interface DraftCandidate extends Omit<ArticleCandidate, 'text' | 'sourceText'> {
  /** 表格编号（1-based）——用户选「1、3」就看它 */
  index: number
  text: string
  /** 中文输入时保留用户给的原句，供候选表人工核对翻译；英文输入为空。 */
  sourceText?: string
  id: string
  /** B267 后 LLM 会挑 emphasized words；旧版没有就空数组（记录结构仍稳定） */
  emphasis: string[]
  /** 该 id 已在 content/pending 里（仅展示用，build 会跳过重复） */
  alreadyPending?: boolean
  /** 拆句后查远程：哪些环境已经有这条（有就不再生成） */
  existsIn?: string[]
}

export interface JupinDraft {
  version: 1
  createdAt: string
  candidates: DraftCandidate[]
}

/**
 * gradeArticles 的输出 → 候选表：
 *   · 句尾署名拆进独立的 `author`（不留在正文里，管理台同一条规则）；
 *   · 词表 / 连读**按最终正文重算** —— 正文一旦被改，旧词表就与下标脱节；
 *   · 重新算 id（id = sha256(text) 前 16 位，正文一变就是另一条）。
 */
export function prepareCandidates(list: ArticleCandidate[], pendingIds: Set<string> = new Set()): DraftCandidate[] {
  return list.map((c, i) => {
    const split = splitAttribution(c.text)
    const text = split.text.trim() || c.text.trim()
    const info = buildWordInfo({
      text,
      meanings: c.meanings,
      reading: readingForLinks(c.tips),
    })
    const id = articleIdOf(text)
    return {
      ...c,
      sourceText: c.sourceText ?? undefined,
      text,
      author: c.author ?? split.author ?? null,
      words: info.words,
      links: info.links,
      index: i + 1,
      id,
      emphasis: Array.isArray((c as ArticleCandidate & { emphasis?: unknown }).emphasis)
        ? ((c as ArticleCandidate & { emphasis?: string[] }).emphasis ?? [])
        : [],
      alreadyPending: pendingIds.has(id),
    }
  })
}

/**
 * 解析用户选择：`1,3,5` / `1、3` / `1-3` / `all` / `全部`。
 * @param total 候选数
 * @returns 1-based 编号（去重、升序）
 * @throws 非法写法 / 越界 / 空选
 */
export function parsePick(raw: string, total: number): number[] {
  const s = String(raw ?? '').trim().toLowerCase()
  if (s === 'all' || s === '*' || s === '全部' || s === '全选') {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  if (!s) throw new Error('还没有选句子：回复编号，例如 1,3 或 1-3')
  const picked = new Set<number>()
  for (const piece of s.split(/[,，、;\s]+/).filter(Boolean)) {
    const range = /^(\d+)\s*[-~–—]\s*(\d+)$/.exec(piece)
    if (range) {
      const a = Number(range[1])
      const b = Number(range[2])
      if (!Number.isInteger(a) || !Number.isInteger(b) || a > b) throw new Error('编号范围写反了：' + piece)
      for (let n = a; n <= b; n++) picked.add(n)
      continue
    }
    const n = Number(piece)
    if (!Number.isInteger(n)) throw new Error('认不出这个编号：' + piece)
    picked.add(n)
  }
  for (const n of picked) {
    if (n < 1 || n > total) throw new Error('编号 ' + n + ' 不在 1–' + total + ' 里')
  }
  return [...picked].sort((a, b) => a - b)
}

/** Markdown 表格单元格：换行压成空格、竖线转义、去首尾空白 */
export function cellText(v: unknown): string {
  return String(v ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 给用户确认的候选表（# / 中文原句 / 英文正文 / 作者 / 中文译文 / 难度 / 标签 / 备注） */
export function candidateTable(candidates: DraftCandidate[]): string {
  const lines = [
    '| # | 中文原句 | 英文（纠错后 / 翻译） | 作者 | 译文 | 难度 | 标签 | 备注 |',
    '|---|---|---|---|---|---|---|---|',
  ]
  for (const c of candidates) {
    const notes: string[] = []
    if (c.rejected) notes.push('不收：' + (c.rejectReason || '不符合标准'))
    if (c.alreadyPending) notes.push('已在待发布')
    if (c.existsIn && c.existsIn.length) notes.push('远程已存在：' + c.existsIn.join(' / '))
    if (c.condenseMode === 'excerpt') notes.push('已压缩：摘录')
    else if (c.condenseMode === 'rewrite') notes.push('已压缩：改写')
    const note = notes.join('；')
    lines.push(
      '| ' +
        [
          c.index,
          cellText(c.sourceText) || '—',
          cellText(c.text),
          cellText(c.author) || '—',
          cellText(c.translation) || '—',
          c.difficulty ?? '—',
          c.tags.length ? c.tags.join(' / ') : '—',
          cellText(note) || '—',
        ].join(' | ') +
        ' |',
    )
  }
  return lines.join('\n')
}

export interface PendingFields {
  text: string
  translation: string
  difficulty: ArticleLevel | null
  tips: ArticleTips
  /** 知识点 v2（确认后由 study.ts 生成）；旧草稿没有这份，只看 tips */
  study?: ArticleStudy | null
  tags: string[]
  rejected: boolean
  rejectReason?: string
  words: unknown[]
}

/**
 * 生成之前的完整度检查（**不猜不补**）：
 * 与 admin 的入库门槛一致（拒收 / 无标签 / 无难度），再加 pending 必须具备的
 * 译文；缺了就直接把原因列出来，别把半条内容存进待发布。
 */
export function pendingProblems(c: PendingFields): string[] {
  const out: string[] = []
  if (c.rejected) out.push('不符合标准：' + (c.rejectReason || '没有共鸣点'))
  if (!String(c.text ?? '').trim()) out.push('正文为空')
  else if (plainWordsOf(c.text).length > MAX_ARTICLE_WORDS) {
    out.push('正文超过 ' + MAX_ARTICLE_WORDS + ' 词上限（' + plainWordsOf(c.text).length + ' 词）')
  } else if (c.words.length !== plainWordsOf(c.text).length) {
    out.push('词表条数 ' + c.words.length + ' 与正文词数 ' + plainWordsOf(c.text).length + ' 对不上')
  }
  if (!String(c.translation ?? '').trim()) out.push('缺少译文')
  if (c.difficulty === null) out.push('缺少难度档位（A1–C2）')
  if (c.tags.length === 0) out.push('没有共鸣标签')
  if (c.study) {
    const issues = validateArticleStudy(c.study, c.text)
    if (issues.length > 0) out.push('study 不合法：' + issues.slice(0, 3).join('；'))
  }
  if (isArticleKnowledge(c.tips)) {
    const issues = validateArticleKnowledge(
      c.tips,
      c.text,
      c.words.length ? (c.words as Array<{ text: string }>) : undefined,
    )
    if (issues.length > 0) out.push('tips 不合法：' + issues.slice(0, 3).join('；'))
  }
  return out
}
