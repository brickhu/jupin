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
 */
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => Record<string, string> }

import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { chatJson } from './pipeline/src/lib/llm'
import type { ArticleCoverRecord } from '../packages/shared/src/types/content'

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
const limit = Number(argValue('limit')) || 50

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}
/** 图库 Key 是「内容生产机」的凭据：--env dev 时也允许从 .env.local 取（不必复制到 .env.dev） */
const localCfg = loadEnv('local')
const pixabayKey = cfg.PIXABAY_API_KEY || localCfg.PIXABAY_API_KEY || ''
const pexelsKey = cfg.PEXELS_API_KEY || localCfg.PEXELS_API_KEY || ''
if (apply && !pixabayKey && !pexelsKey) {
  console.error('缺少 PIXABAY_API_KEY / PEXELS_API_KEY（在 .env.' + envName + ' 里配一个）')
  process.exit(1)
}

interface AdminRow {
  id: string
  text?: string | null
  translation?: string | null
  tags?: string[] | null
  cover?: ArticleCoverRecord | null
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  const body = (await res.json()) as { ok?: boolean; error?: string; data?: T }
  if (!body.ok) throw new Error(body.error || '请求失败：' + path)
  return body.data as T
}

interface Hit {
  source: 'pixabay' | 'pexels'
  fullUrl: string
  thumbUrl: string
  width: number
  height: number
  color: string
  alt: string
  pageUrl: string
  photographer: { name: string; url: string }
  license: string
}

/** 目标尺寸：全图宽 ≤ 1920（手机整屏背景足够；再大只是浪费流量） */
const MAX_FULL_WIDTH = 1920
/** 单张全图上限（超过就认为选错了尺寸，宁可不写） */
const MAX_FULL_BYTES = 3 * 1024 * 1024

/**
 * 读 JPEG 的 SOF 尺寸（不引三方依赖，只扫 marker）。
 * ⚠️ 图库返回的 `imageWidth/imageHeight` 是**原图**，不是我们下载那一档的尺寸；
 *    写进 cover 的必须是**实际下载件**的宽高，否则前端按错误比例留位。
 */
function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return { width: 0, height: 0 }
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue }
    const marker = bytes[i + 1]
    if (marker === 0xd8 || marker === 0xd9) { i += 2; continue }
    const len = (bytes[i + 2] << 8) | bytes[i + 3]
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] }
    }
    i += 2 + len
  }
  return { width: 0, height: 0 }
}

/** 句库封面只收风景/静物：带人物/手/脸/身体的图一律不要（图库标签/alt 能筛掉大部分） */
const PEOPLE_TAG = /\b(people|person|man|woman|girl|boy|child|baby|human|face|portrait|hand|hands|body|model|soldier|worker)\b/i

async function searchPixabay(query: string): Promise<Hit | null> {
  const u = new URL('https://pixabay.com/api/')
  u.searchParams.set('key', pixabayKey)
  u.searchParams.set('q', query)
  u.searchParams.set('image_type', 'photo')
  u.searchParams.set('orientation', 'horizontal')
  u.searchParams.set('safesearch', 'true')
  u.searchParams.set('per_page', '10')
  u.searchParams.set('order', 'popular')
  const res = await fetch(u.toString())
  if (!res.ok) throw new Error('Pixabay HTTP ' + res.status)
  const body = (await res.json()) as {
    hits?: Array<{
      id: number
      largeImageURL: string
      fullHDURL?: string
      webformatURL: string
      imageWidth: number
      imageHeight: number
      pageURL: string
      user: string
      tags: string
    }>
  }
  const hits = (body.hits ?? []).filter(
    (h) => /\.jpe?g(\?|$)/i.test(h.largeImageURL || '') && /\.jpe?g(\?|$)/i.test(h.webformatURL || ''),
  )
  const hit = hits.find((h) => !PEOPLE_TAG.test(h.tags || ''))
  if (!hit) return null
  /** ⭐ 全图优先 fullHD（1920 宽）；没有才退回 large（1280）。缩略图固定 webformat（640）。 */
  return {
    source: 'pixabay',
    fullUrl: hit.fullHDURL || hit.largeImageURL,
    thumbUrl: hit.webformatURL,
    width: hit.imageWidth,
    height: hit.imageHeight,
    color: '#111111',
    alt: hit.tags || query,
    pageUrl: hit.pageURL,
    photographer: { name: hit.user, url: 'https://pixabay.com/users/' + encodeURIComponent(hit.user) + '/' },
    license: 'pixabay-content-license',
  }
}

async function searchPexels(query: string): Promise<Hit | null> {
  const u = new URL('https://api.pexels.com/v1/search')
  u.searchParams.set('query', query)
  u.searchParams.set('orientation', 'landscape')
  u.searchParams.set('per_page', '10')
  const res = await fetch(u.toString(), { headers: { Authorization: pexelsKey } })
  if (!res.ok) throw new Error('Pexels HTTP ' + res.status)
  const body = (await res.json()) as {
    photos?: Array<{
      id: number
      width: number
      height: number
      url: string
      photographer: string
      photographer_url: string
      avg_color?: string
      alt?: string
      src: { large2x: string; medium: string }
    }>
  }
  const photos = (body.photos ?? []).filter((p) => p.src.large2x && p.src.medium)
  const hit = photos.find((p) => !PEOPLE_TAG.test(p.alt || ''))
  if (!hit) return null
  return {
    source: 'pexels',
    fullUrl: hit.src.large2x,
    thumbUrl: hit.src.medium,
    width: hit.width,
    height: hit.height,
    color: hit.avg_color || '#111111',
    alt: hit.alt || query,
    pageUrl: hit.url,
    photographer: { name: hit.photographer, url: hit.photographer_url },
    license: 'pexels-license',
  }
}

async function search(query: string): Promise<Hit | null> {
  if (pixabayKey) return searchPixabay(query)
  if (pexelsKey) return searchPexels(query)
  return null
}

interface QueryPlan {
  query: string
  alt: string
}

async function planQuery(row: AdminRow): Promise<QueryPlan> {
  const plan = await chatJson<QueryPlan>([
    {
      role: 'system',
      content:
        '你是图片检索词生成器。读一句英文和中文译文，输出一个 JSON：\n' +
        '{"query":"2-5 个英文词","alt":"一句中文画面描述"}\n' +
        '要求：query 用于在 Pixabay/Pexels 搜**风景或静物**照片；只描述画面（山、海、窗、书、光、雨、路…）；\n' +
        '不要人物、人脸、手、身体、文字、品牌、logo、具体名人；不要抽象名词堆叠；不要引号/标点。\n' +
        '画面要贴合句子的情绪或意象，但不必直译句子。只输出 JSON。',
    },
    { role: 'user', content: '句子：' + (row.text ?? '') + '\n译文：' + (row.translation ?? '') + '\n标签：' + (row.tags ?? []).join('/') },
  ])
  const query = String(plan?.query ?? '').trim().replace(/[^\w\s-]/g, '').slice(0, 80)
  if (!query) throw new Error('LLM 没给 query')
  return { query, alt: String(plan?.alt ?? '').trim() }
}

/**
 * ⚠️ 图库 CDN（Cloudflare）会按 TLS 指纹拒掉 Node 的 fetch（直接 429，即使带 UA），
 *    所以下载走系统 curl；它同时负责超时与失败退出码。
 */
async function download(url: string): Promise<Uint8Array> {
  const tmp = join(tmpdir(), 'jupin-cover-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.jpg')
  try {
    let lastErr: unknown = null
    /** 图库 CDN 偶发 429：退避重试（不并发，避免自己把自己限流） */
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await promisify(execFile)('curl', ['-fsSL', '--max-time', '40', '-o', tmp, url])
        return new Uint8Array(await readFile(tmp))
      } catch (err) {
        lastErr = err
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
      }
    }
    throw lastErr
  } finally {
    await unlink(tmp).catch(() => {})
  }
}

function toArrayBuffer(u: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(u.byteLength)
  new Uint8Array(ab).set(u)
  return ab
}

async function upload(row: AdminRow, hit: Hit, meta: Omit<ArticleCoverRecord, 'key' | 'thumbKey'>, full: Uint8Array, thumb: Uint8Array): Promise<void> {
  const form = new FormData()
  form.set('full', new Blob([toArrayBuffer(full)], { type: 'image/jpeg' }), 'full.jpg')
  form.set('thumb', new Blob([toArrayBuffer(thumb)], { type: 'image/jpeg' }), 'thumb.jpg')
  form.set(
    'meta',
    JSON.stringify({
      source: meta.source,
      width: meta.width,
      height: meta.height,
      color: meta.color,
      alt: meta.alt,
      pageUrl: meta.pageUrl,
      photographer: meta.photographer,
      license: meta.license,
      query: meta.query,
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
    const plan = await planQuery(row)
    console.log(`\n[cover] ${row.id}  query=${plan.query}`)
    console.log('  ' + String(row.text ?? '').slice(0, 60))
    if (!apply) continue

    const hit = await search(plan.query)
    if (!hit) {
      console.log('  ✗ 没搜到图，跳过（cover 留空）')
      failed++
      continue
    }
    // 顺序下载（并发容易被图库 CDN 判成异常流量）
    const full = await download(hit.fullUrl)
    const thumb = await download(hit.thumbUrl)
    const size = jpegSize(full)
    if (size.width === 0 || size.height === 0) throw new Error('下载件不是有效 JPEG')
    if (size.width > MAX_FULL_WIDTH) {
      throw new Error(`全图宽 ${size.width}px 超过 ${MAX_FULL_WIDTH}px（应选更小一档）`)
    }
    if (full.byteLength > MAX_FULL_BYTES) {
      throw new Error(`全图 ${Math.round(full.byteLength / 1024)}KB 超过 ${MAX_FULL_BYTES / 1024 / 1024}MB`)
    }
    await writeFile(join(staging, row.id + '.jpg'), full)
    await writeFile(join(staging, row.id + '.thumb.jpg'), thumb)
    await upload(
      row,
      hit,
      {
        source: hit.source,
        width: size.width,
        height: size.height,
        color: hit.color,
        alt: hit.alt,
        pageUrl: hit.pageUrl,
        photographer: hit.photographer,
        license: hit.license,
        query: plan.query,
      },
      full,
      thumb,
    )
    ok++
    console.log(`  ✓ ${hit.source} ${size.width}x${size.height}（${Math.round(full.byteLength / 1024)}KB）  ${hit.photographer.name}`)
  } catch (err) {
    failed++
    console.log('  ✗ ' + (err as Error).message)
  }
}

console.log(`\n[cover] 完成：写入 ${ok} · 失败 ${failed} · 目标 ${rows.length}`)
if (!apply) console.log('[cover] 这是 dry-run；加 --apply 才会下载/上传/写库')
