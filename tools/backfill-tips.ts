#!/usr/bin/env node
/**
 * ⭐ **回填语法建议**（`articles.tips[].kind='grammar'`）—— 只补缺，不覆盖已有条目。
 *
 * ## 为什么需要它
 * `tips` 的两种 kind（reading / grammar）是 B136 定的结构，但历史内容只有一句
 * `advice`（迁移后成了 reading）。语法建议从来没有生产过 —— 这一步用 LLM
 * **只为缺 grammar 的句子补一条**，不动朗读建议、不动正文。
 *
 * ## 口径
 * · 每句一条，中文，≤60 字：只说**一个最值得记住的结构**（时态 / 从句 / 倒装 /
 *   固定搭配 / 非谓语…），说人话；不重复词义与发音，不写「注意时态」这种空话；
 * · 模型认为没有值得讲的点 ⇒ 空字符串，这一句就不加（**不凑数**）；
 * · 已有 grammar 的句子默认跳过（`--force` 才重写）。
 *
 * ## 用法
 *
 *     npx tsx tools/backfill-tips.ts --env dev            # 只报告（默认）
 *     npx tsx tools/backfill-tips.ts --env dev --apply    # 真的写
 *
 * 环境变量：`ADMIN_TOKEN` / `ADMIN_API_URL` 来自 `.env.<env>`；
 * LLM 走 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`（同一份 `.env.<env>`）。
 */
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => Record<string, string> }

const args = process.argv.slice(2)
const envArg = args.find((a) => a.startsWith('--env=')) ?? (args.includes('--env') ? args[args.indexOf('--env') + 1] : '')
const envName = (envArg || 'local').replace(/^--env=/, '')
const apply = args.includes('--apply')
const force = args.includes('--force')

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}

/** 一次喂给模型的句子数 —— 太多会漏段，太少浪费往返；实测 8 稳定 */
const BATCH = 8

import { chatJson } from './pipeline/src/lib/llm'
import { normalizeTips } from '../packages/shared/src/types/content'
import type { ArticleTips } from '../packages/shared/src/types/content'

interface AdminRow {
  id: string
  text?: string | null
  translation?: string | null
  difficulty?: string | null
  tips?: ArticleTips | null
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

const SYSTEM = `你是「句拼」的英语朗读内容编辑。用户给你若干段英文，每段带编号。
为**每一段**写一条**语法建议**（中文），要求：
· 只说这句话里**最值得记住的一个结构**：时态 / 从句 / 虚拟 / 倒装 / 固定搭配 / 非谓语 / 被动 …
· **说人话**：先点出结构（术语可留可去），再说它在这句里起了什么作用；
  例：「Not only 放句首 ⇒ 主句部分倒装：did the public…」
· **≤60 字**，一句话说完；不换行、不加序号；
· **不要重复词义**（那是词表的事），**不要讲发音**（那是朗读建议的事）；
· **不要写空话**（「注意时态」「多读几遍」「这句语法不难」）—— 没有值得讲的点就给空字符串。
只输出 JSON，不要解释：
{ "items": [ { "index": 1, "grammar": "……" } ] }
条数必须等于输入段数，index 从 1 开始。`

interface GrammarOut {
  items?: Array<{ index?: unknown; grammar?: unknown }>
}

function grammarOf(raw: GrammarOut, index: number): string {
  if (!Array.isArray(raw.items)) return ''
  const hit = raw.items.find((it) => Number(it?.index) === index)
  const text = typeof hit?.grammar === 'string' ? hit.grammar.trim() : ''
  return text.length > 160 ? '' : text
}

const data = await getJson<{ items: AdminRow[] }>('/api/admin/articles?limit=200')
const rows = (data.items ?? []).filter((r) => String(r.text ?? '').trim() !== '')

const targets = rows.filter((r) => {
  // 新结构化 tips 不再走旧数组 grammar 回填
  if (r.tips && !Array.isArray(r.tips)) return false
  const tips = normalizeTips(r.tips)
  return force || !tips.some((t) => t.kind === 'grammar')
})

console.log(
  `[tips] 目标 ${base} · ${rows.length} 句 · 缺语法建议 ${targets.length} 句 · ${apply ? '写入' : '只报告'}`,
)
if (targets.length === 0) process.exit(0)

let written = 0
let skipped = 0
let failed = 0

for (let start = 0; start < targets.length; start += BATCH) {
  const batch = targets.slice(start, start + BATCH)
  const user = batch
    .map((r, i) => `【第 ${i + 1} 段】（${r.difficulty || '难度未定'}）${String(r.text).trim()}`)
    .join('\n\n')

  let raw: GrammarOut
  try {
    raw = await chatJson<GrammarOut>([
      { role: 'system', content: SYSTEM },
      { role: 'user', content: user },
    ])
  } catch (err) {
    failed += batch.length
    console.log(`  ✗ 第 ${start + 1}–${start + batch.length} 句调用失败：${(err as Error).message}`)
    continue
  }

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i]!
    if (row.tips && !Array.isArray(row.tips)) continue
    const grammar = grammarOf(raw, i + 1)
    if (!grammar) {
      skipped++
      console.log(`  · ${row.id} 没有值得讲的语法点（跳过）`)
      continue
    }
    const tips = normalizeTips(row.tips)
    const next = [...tips.filter((t) => t.kind !== 'grammar'), { kind: 'grammar' as const, text: grammar }]
    if (!apply) {
      console.log(`  ✓ ${row.id} 语法建议：${grammar}`)
      written++
      continue
    }
    try {
      await putJson('/api/admin/articles/' + encodeURIComponent(row.id), { tips: next })
      written++
      console.log(`  ✓ ${row.id} 已写入：${grammar}`)
    } catch (err) {
      failed++
      console.log(`  ✗ ${row.id} 写入失败：${(err as Error).message}`)
    }
  }
}

console.log(
  `[tips] 完成：${apply ? '写入' : '可写'} ${written} · 无语法点 ${skipped} · 失败 ${failed}` +
    (apply ? '' : '（只报告，加 --apply 才写）'),
)
