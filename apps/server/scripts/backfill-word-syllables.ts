/**
 * ⭐ 回填内容词表的**发音音节数**（`articles.words[].pronunciationSyllableCount`）。
 *
 * 默认 dry-run，只报告缺口；加 `--apply` 才通过内容写入方 `updateArticleWords`
 * 只改 `words` 列（不动正文、tips、发布状态）。来源是内容流水线同一个
 * `pronunciationSyllableCountOf`（CMU 发音词典的元音核数），不是拼写分拍、不是引擎返回值。
 *
 * 词典未收录的词保持缺失（运行时按 1 个音节兜底），并在报告里列为缺口 —— 不编造发音。
 */
import type { ArticleWordItem } from '@jushuo/shared'
import { db } from '../src/db'
import { articles } from '../src/db/schema'
import { updateArticleWords } from '../src/services/article-content'
import { pronunciationSyllableCountOf } from '../../../tools/pipeline/src/lib/word-info'

const apply = process.argv.includes('--apply')
const rows = await db
  .select({ id: articles.id, text: articles.text, words: articles.words })
  .from(articles)

let wordCount = 0
let already = 0
let filled = 0
let unknown = 0
let changedArticles = 0
const unknownSamples: string[] = []

for (const row of rows) {
  const words = Array.isArray(row.words) ? (row.words as ArticleWordItem[]) : []
  if (words.length === 0) continue
  let changed = false
  const next = words.map((w) => {
    wordCount++
    const current = Number(w.pronunciationSyllableCount)
    if (Number.isInteger(current) && current > 0) {
      already++
      return w
    }
    const text = String(w.text ?? '')
    /** 纯标点 / 数字没有英文词可查（评分也不计这些 token），不算数据缺口 */
    if (!/[A-Za-z]/.test(text)) return w
    const n = pronunciationSyllableCountOf(text)
    if (n === null) {
      unknown++
      if (unknownSamples.length < 30) unknownSamples.push(text)
      return w
    }
    filled++
    changed = true
    return { ...w, pronunciationSyllableCount: n }
  })
  if (!changed) continue
  changedArticles++
  if (apply) await updateArticleWords(row.id, next)
}

console.log(apply ? '⚠️ APPLY：只更新 articles.words 中的 pronunciationSyllableCount' : '（只看不改；加 --apply 才写回）')
console.log('扫描文章：' + rows.length + '；含词表：' + rows.filter((r) => Array.isArray(r.words) && r.words.length > 0).length)
console.log('词条：' + wordCount + '；已有：' + already + '；本次可补：' + filled + '；词典查不到：' + unknown)
console.log('将有变化的文章：' + changedArticles)
if (unknownSamples.length > 0) {
  console.log('词典未收录样例（保持缺失，运行时按 1 兜底）：' + unknownSamples.join(' / '))
}
if (apply) console.log('✅ 已写回')
else console.log('✅ 预演完成（未写库）')
process.exit(0)
