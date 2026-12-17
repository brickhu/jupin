#!/usr/bin/env node
/**
 * ⭐ **给句库补封面**（B154）—— 本地生产机执行：
 *
 *   LLM 出检索词 → Pixabay / Pexels 搜索 → 下载 full + thumb 到本地 →
 *   通过管理接口上传到静态存储 → 写 articles.cover
 *
 * 用法：
 *
 *   npx tsx tools/fetch-covers.ts --env local            # 只生成检索词，不下载/不写
 *   npx tsx tools/fetch-covers.ts --env local --apply    # 下载 + 上传 + 写 cover
 *   npx tsx tools/fetch-covers.ts --env dev --apply
 *   npx tsx tools/fetch-covers.ts --env local --apply --id <articleId> --force
 *
 * ⚠️ 需要 `PIXABAY_API_KEY` 或 `PEXELS_API_KEY`（写进 .env.local / .env.dev）。
 * ⚠️ 图片是**本地下载后上传**的：服务端不抓第三方图库，运行时也不依赖外部图床。
 * ⚠️ skill 的待发布候选走同一份 `cover-art.ts`（只产字节 + meta，不写环境）；
 *    本脚本只服务**已经在某个环境里的句子**补封面。
 */
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => Record<string, string> }

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { ArticleCoverRecord } from '../packages/shared/src/types/content'
import { generateCoverArt, planCoverQuery, type CoverArtifact, type CoverSubject } from './pipeline/src/lib/cover-art'

const args = process.argv.slice(2)
/** `--name=value` 与 `--name value` 两种写法都收（人手动敲时更常写后者） */
function argValue(name: string): string {
  const eq = args.find((a) => a.startsWith('--' + name + '='))
  if (eq) return eq.slice(name.length + 3)
  const i = args.indexOf('--' + name)
  return i >= 0 ? String(args[i + 1] ?? '') : ''
}
const envName = (argValue('env') || 'local').replace(/^--env=/, '')
const apply = args.includes('--apply')
const force = args.includes('--force')
const oneId = argValue('id')
const forcedQuery = argValue('query')
const limit = Number(argValue('limit')) || 50

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || process.env.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || process.env.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}
/** 图库 Key 是「内容生产机」的凭据：--env dev 时也允许从 .env.local 取（不必复制到 .env.dev） */
const localCfg = loadEnv('local')
const pixabayKey = cfg.PIXABAY_API_KEY || process.env.PIXABAY_API_KEY || localCfg.PIXABAY_API_KEY || ''
const pexelsKey = cfg.PEXELS_API_KEY || process.env.PEXELS_API_KEY || localCfg.PEXELS_API_KEY || ''
if (apply && !pixabayKey && !pexelsKey) {
  console.error('缺少 PIXABAY_API_KEY / PEXELS_API_KEY（在 .env.' + envName + ' 里配一个）')
  process.exit(1)
}

interface AdminRow extends CoverSubject {
  id: string
  cover?: ArticleCoverRecord | null
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  const body = (await res.json()) as { ok?: boolean; error?: string; data?: T }
  if (!body.ok) throw new Error(body.error || '请求失败：' + path)
  return body.data as T
}

function toArrayBuffer(u: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(u.byteLength)
  new Uint8Array(ab).set(u)
  return ab
}

async function upload(row: AdminRow, art: CoverArtifact): Promise<void> {
  const form = new FormData()
  form.set('full', new Blob([toArrayBuffer(art.full)], { type: 'image/jpeg' }), 'full.jpg')
  form.set('thumb', new Blob([toArrayBuffer(art.thumb)], { type: 'image/jpeg' }), 'thumb.jpg')
  form.set(
    'meta',
    JSON.stringify({
      source: art.meta.source,
      width: art.meta.width,
      height: art.meta.height,
      color: art.meta.color,
      alt: art.meta.alt,
      pageUrl: art.meta.pageUrl,
      photographer: art.meta.photographer,
      license: art.meta.license,
      query: art.meta.query,
    }),
  )
  const res = await fetch(base + '/api/admin/articles/' + encodeURIComponent(row.id) + '/cover', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form,
  })
  const body = (await res.json()) as { ok?: boolean; error?: string }
  if (!res.ok || !body.ok) throw new Error(body.error || '上传 HTTP ' + res.status)
}

const list = await getJson<{ items: AdminRow[] }>('/api/admin/articles?limit=200')
/** 已经用在别的句子上的封面页：同一次运行内不重复 */
const usedPages = new Set<string>()
for (const r of list.items) {
  const page = r.cover?.pageUrl
  if (page) usedPages.add(page)
}

const rows = list.items
  .filter((r) => (oneId ? r.id === oneId : true))
  .filter((r) => force || !r.cover)
  .slice(0, limit)

if (rows.length === 0) {
  console.log('[cover] 没有需要补封面的句子')
  process.exit(0)
}

const staging = join(process.cwd(), 'content', 'cover-staging')
if (apply) await mkdir(staging, { recursive: true })

let ok = 0
let failed = 0
for (const row of rows) {
  try {
    const plan = forcedQuery ? { query: forcedQuery, alt: '' } : await planCoverQuery(row)
    console.log(`\n[cover] ${row.id}  query=${plan.query}`)
    console.log('  ' + String(row.text ?? '').slice(0, 60))
    if (!apply) continue

    const art = await generateCoverArt(row, { pixabayKey, pexelsKey, forcedQuery: plan.query, usedPages })
    if (!art) {
      console.log('  ✗ 没搜到图，跳过（cover 留空）')
      failed++
      continue
    }
    await writeFile(join(staging, row.id + '.jpg'), art.full)
    await writeFile(join(staging, row.id + '.thumb.jpg'), art.thumb)
    await upload(row, art)
    ok++
    console.log(
      `  ✓ ${art.meta.source} ${art.meta.width}x${art.meta.height}（${Math.round(art.full.byteLength / 1024)}KB）  ` +
        art.meta.photographer.name,
    )
  } catch (err) {
    failed++
    console.log('  ✗ ' + (err as Error).message)
  }
}

console.log(`\n[cover] 完成：写入 ${ok} · 失败 ${failed} · 目标 ${rows.length}`)
/** ⚠️ `--id` 单句模式没写出封面 ⇒ 非 0 退出，管理台才会在任务日志里报出来 */
if (oneId && ok === 0) process.exitCode = 2
if (!apply) console.log('[cover] 这是 dry-run；加 --apply 才会下载/上传/写库')
