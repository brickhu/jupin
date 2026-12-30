#!/usr/bin/env node
/**
 * ⭐ **存量内容按共鸣词表重新归类**（B139）。
 *
 * 口径：12 个共鸣标签（`packages/shared/src/tags.ts` 是唯一真相）。
 * 由火山方舟 System One 多选判定（每个标签一个 4 档贴合度得分，最多 3 个）；
 * 一个都不符合 ⇒ 拒收（不写标签）。
 *
 * 用法（默认只报告；`--apply` 才写 tags）：
 *
 *     npx tsx tools/reclassify-tags.ts --env local
 *     npx tsx tools/reclassify-tags.ts --env dev --apply
 *
 * ⚠️ 拒收的存量**默认原样保留旧标签**（不自动清空 / 不自动下架）——
 *    怎么处理它们是产品决定；本脚本只把名单列出来。
 */
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => Record<string, string> }

import { filterKnownTags } from '../packages/shared/src/tags'
import { analyzeDifficulty } from './pipeline/src/lib/difficulty-guard'
import { evaluateArticleMeta } from './pipeline/src/lib/system-one'

const args = process.argv.slice(2)
const envArg = args.find((a) => a.startsWith('--env=')) ?? (args.includes('--env') ? args[args.indexOf('--env') + 1] : '')
const envName = (envArg || 'local').replace(/^--env=/, '')
const apply = args.includes('--apply')
const limitArg = args.find((a) => a.startsWith('--limit=')) ?? ''
const limit = numberOr(Number(limitArg.split('=')[1]), 200)

function numberOr(n: number, def: number): number {
  return Number.isFinite(n) && n > 0 ? n : def
}

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}

const BATCH = 6

interface AdminRow {
  id: string
  text?: string | null
  translation?: string | null
  difficulty?: string | null
  tags?: string[] | null
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  const body = (await res.json()) as { ok?: boolean; error?: string; data?: T }
  if (!body.ok) throw new Error(body.error || '请求失败：' + path)
  return body.data as T
}

async function putJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(base + path, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; data?: T }
  if (!res.ok || !json.ok) throw new Error(json.error || 'HTTP ' + res.status)
  return json.data as T
}

const data = await getJson<{ items: AdminRow[] }>('/api/admin/articles?limit=200')
const rows = (data.items ?? []).filter((r) => String(r.text ?? '').trim() !== '').slice(0, limit)

console.log(`[tags] 目标 ${base} · ${rows.length} 句 · ${apply ? '写入' : '只报告'}`)

const counts = new Map<string, number>()
const rejects: Array<{ id: string; text: string; reason: string }> = []
let written = 0
let failed = 0

for (let start = 0; start < rows.length; start += BATCH) {
  const batch = rows.slice(start, start + BATCH)
  const texts = batch.map((r) => String(r.text).trim())
  let evaluated: Array<Awaited<ReturnType<typeof evaluateArticleMeta>>>
  try {
    evaluated = await Promise.all(
      texts.map((text) => evaluateArticleMeta(text, analyzeDifficulty(text))),
    )
  } catch (err) {
    failed += batch.length
    console.log(`  ✗ 第 ${start + 1}–${start + batch.length} 句调用失败：${(err as Error).message}`)
    continue
  }

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i]!
    const tags = filterKnownTags(evaluated[i]!.tags)
    const rejected = tags.length === 0
    const reason = rejected ? 'System One 没有判定任何共鸣标签' : ''

    const old = Array.isArray(row.tags) ? row.tags : []
    /**
     * ⭐ 存量是**增量**：旧标签原样保留，只把新词表里的标签追加到后面。
     *    一个都不符合 ⇒ 不动（旧标签保留）。
     */
    const next = rejected ? old : [...old, ...tags.filter((t) => !old.includes(t))]
    const line = `${row.id}  ${old.join('/') || '∅'} → ${rejected ? '不补（保留旧标签）' : next.join('/')}`
    console.log('  ' + line + '  ' + String(row.text).trim().slice(0, 42))
    if (rejected) {
      rejects.push({ id: row.id, text: String(row.text).trim(), reason })
      continue
    }
    for (const t of tags) counts.set(t, (counts.get(t) ?? 0) + 1)

    if (apply) {
      try {
        await putJson('/api/admin/articles/' + encodeURIComponent(row.id), { tags: next })
        written++
      } catch (err) {
        failed++
        console.log(`    ✗ ${row.id} 写入失败：${(err as Error).message}`)
      }
    }
  }
}

console.log('\n[tags] 分布：')
for (const [tag, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${tag}\t${n}`)
}
console.log(`\n[tags] 拒收 ${rejects.length} 句` + (rejects.length ? '（存量旧标签默认保留，等产品决定）' : ''))
for (const r of rejects) console.log(`  ✗ ${r.id}  ${r.reason}  ${r.text.slice(0, 50)}`)
console.log(
  `\n[tags] 完成：${apply ? '写入' : '可写'} ${apply ? written : rows.length - rejects.length} · 拒收 ${rejects.length} · 失败 ${failed}` +
    (apply ? '' : '（只报告，加 --apply 才写）'),
)
