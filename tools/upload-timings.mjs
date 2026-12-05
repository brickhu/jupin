#!/usr/bin/env node
/**
 * ⭐ **把本机 `content/audio/*.json`（逐词时间戳 + 响度包络）传到云端的对象存储。**
 *
 * ⚠️⚠️ 为什么需要这个脚本（用户 2026-12-05）：
 *   标准音 mp3 一直有上传通道（管理台 → `/api/admin/articles/:id/audio`），
 *   但**时间戳/包络那份 JSON 从来没有被传过**。云端详情接口 `audio.timing` 因此恒为 null：
 *     · 真机逐词高亮只能"按时长估算"（看着像对，其实不准）；
 *     · 底部渐变光没有响度数据 ⇒ 完全不跟拍。
 *   而本机（读盘）一切正常 —— 于是表现得像"代码问题"，实际是数据没同步。
 *
 * 用法（默认只报告，`--apply` 才真的上传）：
 *   node tools/upload-timings.mjs --env dev
 *   node tools/upload-timings.mjs --env dev --apply
 *
 * 环境变量：`ADMIN_TOKEN`、`ADMIN_API_URL`（tools/env.mjs 会按 --env 载入 .env.<env>）。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { loadEnv } from './env.mjs'

const args = process.argv.slice(2)
const envName = (args.find((a) => a.startsWith('--env=')) ?? args[args.indexOf('--env') + 1] ?? 'local').replace('--env=', '')
const apply = args.includes('--apply')

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}

const dir = resolve(process.cwd(), 'content/audio')
const files = readdirSync(dir).filter((f) => f.endsWith('.json'))

console.log(`[timing] 目标 ${base} · 本地 ${files.length} 份时间戳 · ${apply ? '上传' : '只报告'}`)

let ok = 0
let fail = 0
for (const f of files) {
  const id = f.replace(/\.json$/, '')
  const raw = JSON.parse(readFileSync(join(dir, f), 'utf8'))
  const items = Array.isArray(raw.items) ? raw.items : []
  if (items.length === 0) {
    console.log(`  - ${id} 跳过（没有 items）`)
    continue
  }
  if (!apply) {
    console.log(`  · ${id} ${items.length} 词 / ${raw.levels?.length ?? 0} 帧`)
    ok++
    continue
  }
  try {
    const res = await fetch(`${base}/api/admin/articles/${id}/timing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(raw),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(body).slice(0, 160))
    ok++
    /** ⭐ 服务端把入库后的词数回给我们：就是"确实写进去了"的证据 */
    const back = Number(body?.readBack ?? 0)
    console.log(`  ✓ ${id} 入库 ${back} 词`)
  } catch (err) {
    fail++
    console.log(`  ✗ ${id} ${err.message}`)
  }
}

console.log(`[timing] 完成：成功 ${ok} / 失败 ${fail}${apply ? '' : '（未上传，加 --apply 才写云端）'}`)
