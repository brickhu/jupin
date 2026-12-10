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
import { fileURLToPath } from 'node:url'
import { chatJson } from './pipeline/src/lib/llm'
import type { ArticleCoverRecord } from '../packages/shared/src/types/content'
import { knownTagsOf } from '../packages/shared/src/tags'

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

/**
 * ⭐ 用户要的封面只有五类：天空 / 大海 / 风景 / 空街道 / 静物。
 *    图库 tags/alt 先筛类别，再用图片边缘密度筛「够不够干净」。
 */
const PEOPLE_TAG = /\b(people|person|man|woman|girl|boy|child|baby|human|face|portrait|hand|hands|body|model|soldier|worker)\b/i
/** 类别：命中之一才算候选 */
const SCENE_TAG = /\b(sky|skies|cloud|clouds|sea|ocean|horizon|beach|coast|shore|landscape|mountain|mountains|field|fields|meadow|street|streets|road|roads|alley|still life|vase|table|fruit|book|window)\b/i
/** 这些词不代表"干净"，但也不直接淘汰；只用于加分 */
const CALM_TAG = /\b(minimal|minimalist|calm|quiet|empty|simple|plain|fog|mist|soft|silhouette|negative space|clean)\b/i
/** 非静物画面里出现这些具体物体就不要（船/飞机/车/房子…都会把背景变成"一张照片"） */
const OBJECT_TAG = /\b(boat|boats|ship|ships|yacht|sailboat|airplane|plane|aircraft|bird|birds|animal|animals|car|cars|vehicle|vehicles|house|houses|building|buildings|tree|trees|branch|branches|forest|forests|horse|horses|carousel|statue|sculpture|toy|toys)\b/i
const STILL_TAG = /\b(still life|vase|table|fruit|book|bowl|cup)\b/i
/** 氛围词：雾/暮色/雨/光影/电影感 —— 同样干净，但比"大白天蓝天"有情绪 */
const ATMOS_TAG = /\b(fog|foggy|mist|misty|dusk|twilight|dawn|sunset|sunrise|rain|rainy|shadow|shadows|light|cinematic|moody|atmospheric|dramatic|golden hour|silhouette|dark)\b/i
/** 用户要的两种风格：冷调胶片 / 暖调黄昏电影感 */
const STYLE_TAG = /\b(film|cinematic|muted|desaturated|cold|warm|golden hour|silhouette|fog|mist|atmospheric|dramatic|dark|negative space)\b/i

/**
 * 给候选图打分（不是硬筛）：越像"抽象背景"分越高，出现人物/杂乱物体直接淘汰。
 * ⭐ 图库的 tags 顺序不可靠，取**最高分**而不是第一条。
 */
function cleanScore(tags: string): number {
  if (!tags) return -1
  /** ⭐ 现在优先「和句子有关」：物件/场景不再一律排除，只挡人物 */
  if (PEOPLE_TAG.test(tags)) return -1
  let score = 0
  if (STYLE_TAG.test(tags)) score += 4
  if (ATMOS_TAG.test(tags)) score += 3
  if (CALM_TAG.test(tags)) score += 1
  return score
}

async function searchPixabay(query: string): Promise<Hit | null> {
  const u = new URL('https://pixabay.com/api/')
  u.searchParams.set('key', pixabayKey)
  u.searchParams.set('q', query)
  u.searchParams.set('image_type', 'photo')
  u.searchParams.set('orientation', 'horizontal')
  u.searchParams.set('safesearch', 'true')
  u.searchParams.set('per_page', '10')
  u.searchParams.set('order', 'popular')
  /** 随机翻页：避免每句都拿到同一张「最热门」背景 */
  u.searchParams.set('page', String(1 + Math.floor(Math.random() * 4)))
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
  const scored = hits.map((h) => ({ h, score: cleanScore(h.tags || '') })).sort((a, b) => b.score - a.score)
  const hit = scored[0]?.score >= 0 ? scored[0].h : null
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
  const scored = photos.map((p) => ({ p, score: cleanScore(p.alt || '') })).sort((a, b) => b.score - a.score)
  const hit = scored[0]?.score >= 0 ? scored[0].p : null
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

/**
 * 检索兜底：句义词可能搜不到「抽象背景」，依次退到几个稳定的极简背景词。
 * ⚠️ 只换检索词，不换"干净"标准；全都没命中就留空，不硬塞风景照。
 */
const FALLBACK_QUERIES = [
  'misty sea dusk',
  'foggy field dawn',
  'empty street rainy night',
  'still life window light shadow',
  'moody twilight sky',
  'calm sea fog sunset',
  'foggy landscape minimal',
  /** ⭐ 实在搜不到目标图时的兜底：随机图，保证新句不是空封面 */
  'random',
  'abstract background',
]

/** 本次运行已经用过的图：避免三句拿到同一张背景 */
const usedPages = new Set<string>()

async function search(query: string): Promise<Hit | null> {
  for (const q of [query, ...FALLBACK_QUERIES]) {
    const hit = pixabayKey ? await searchPixabay(q) : pexelsKey ? await searchPexels(q) : null
    if (hit && !usedPages.has(hit.pageUrl)) return hit
  }
  return null
}

interface QueryPlan {
  query: string
  alt: string
}

/**
 * ⭐ **分类决定气氛，句子决定内容**（用户 2026-12-10 定）：
 *    · 主标签（tags[0]）→ 固定的色调 / 光线 / 风格；
 *    · 句子只决定"拍什么"（subject），由 LLM 从内容里出。
 *
 * ⇒ 同一个分类下的封面共享气氛，换句子只换主体；不再让每句自己带氛围词。
 */
const MOOD_BY_TAG: Record<string, string> = {
  孤独: 'cold blue fog minimal',
  治愈: 'soft warm cream light',
  燃: 'golden hour dramatic silhouette',
  时间: 'muted nostalgic film grain',
  爱: 'warm dusk soft silhouette',
  认知: 'cool blue clean hard light',
  通透: 'clear low contrast negative space',
  智慧: 'dark moody fog chiaroscuro',
  自由: 'open sky windy bright',
  幽默: 'bright warm playful light',
  扎心: 'cold shadow desaturated',
  成长: 'dawn mist green film',
}

function moodOf(row: AdminRow): string {
  const primary = knownTagsOf(row.tags)[0] ?? ''
  return MOOD_BY_TAG[primary] ?? 'muted cinematic film'
}

async function planQuery(row: AdminRow): Promise<QueryPlan> {
  const plan = await chatJson<QueryPlan>([
    {
      role: 'system',
      content:
        '你是画面检索词生成器。读一句英文和中文译文，输出一个 JSON：\n' +
        '{"query":"2-5 个英文词","alt":"一句中文画面描述"}\n' +
        'query 必须包含**句子里的具体主体/物件/场景**（例如 mirror / reflection / road / clock / book / window / sea / mountain）；\n' +
        '不要把句子只归纳成抽象情绪（如 loneliness / hope / life 这种单独一个词）；\n' +
        '如果句子是比喻，取喻体（如 "life like a mirror" ⇒ mirror reflection）；\n' +
        '不要人物、人脸、手、文字、品牌、logo；不要引号/标点；只输出 JSON。\n' +
        '画面要能让人一眼看出和这句有关。',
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
/** 本地图片处理脚本（缩宽 + 压 JPEG） */
const COVER_SCRIPT = fileURLToPath(new URL('./lib/cover-image.py', import.meta.url))
const METRICS_SCRIPT = fileURLToPath(new URL('./lib/cover-metrics.py', import.meta.url))
/** 边缘密度上限：超过就是「花/纹理/水花」这类高信息量图，不要 */
const MAX_EDGE = 35

/**
 * 本地只做「缩放到目标宽 + 压 JPEG」，**不模糊**：
 * 干净靠"选图"保证（只选 gradient/abstract 背景），不靠后期糊掉。
 */
async function processCover(bytes: Uint8Array, width: number, quality = 86): Promise<Uint8Array> {
  const src = join(tmpdir(), 'jupin-cover-src-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.jpg')
  const dst = src.replace('.jpg', '.out.jpg')
  try {
    await writeFile(src, bytes)
    await promisify(execFile)('python3', [COVER_SCRIPT, src, dst, String(width), '0', String(quality)])
    return new Uint8Array(await readFile(dst))
  } finally {
    await unlink(src).catch(() => {})
    await unlink(dst).catch(() => {})
  }
}

/** 图片复杂度（边缘密度）—— 不下载解码大图，只在 256×256 上算 */
async function imageEdge(bytes: Uint8Array): Promise<number> {
  const tmp = join(tmpdir(), 'jupin-cover-metric-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.jpg')
  try {
    await writeFile(tmp, bytes)
    const { stdout } = await promisify(execFile)('python3', [METRICS_SCRIPT, tmp])
    return Number(JSON.parse(stdout).edge) || 0
  } finally {
    await unlink(tmp).catch(() => {})
  }
}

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
/** 已经用在别的句子上的封面页：同一次运行内不重复 */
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
    const plan = forcedQuery ? { query: forcedQuery, alt: '' } : await planQuery(row)
    /** ⭐ 把风格词拼进检索词：不是搜完再筛，而是搜的时候就按这个风格找 */
    const styledQuery = forcedQuery ? forcedQuery : plan.query
    console.log(`\n[cover] ${row.id}  query=${styledQuery}`)
    console.log('  ' + String(row.text ?? '').slice(0, 60))
    if (!apply) continue

    let hit = await search(styledQuery)
    if (!hit) {
      console.log('  ✗ 没搜到图，跳过（cover 留空）')
      failed++
      continue
    }
    // 只下一次原图（缩略图由本地处理生成，少一次 CDN 请求）
    let raw = await download(hit.fullUrl)
    let full = await processCover(raw, 1280, 86)
    let edge = await imageEdge(full)
    /**
     * ⭐ 目标图太复杂不再直接失败：换一张随机兜底图；
     *    随机图也复杂就**接受**，保证入库一定有封面（编辑可在管理台换）。
     */
    if (edge > MAX_EDGE) {
      console.log(`  ⚠️ 目标图偏复杂（edge=${edge}），换随机兜底`)
      const fb = await search('random')
      if (fb && fb.pageUrl !== hit.pageUrl) {
        try {
          raw = await download(fb.fullUrl)
          const f2 = await processCover(raw, 1280, 86)
          const e2 = await imageEdge(f2)
          if (e2 < edge) {
            hit = fb
            full = f2
            edge = e2
            console.log(`  ✓ 已换随机图（edge=${edge}）`)
          }
        } catch (err) {
          console.log('  ⚠️ 随机兜底下载失败，沿用原图：' + (err as Error).message)
        }
      }
      if (edge > MAX_EDGE) console.log(`  ⚠️ 仍偏复杂（edge=${edge}），为保证有封面继续使用`)
    }
    const thumb = await processCover(full, 640, 84)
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
    usedPages.add(hit.pageUrl)
    ok++
    console.log(`  ✓ ${hit.source} ${size.width}x${size.height}（${Math.round(full.byteLength / 1024)}KB）  ${hit.photographer.name}`)
  } catch (err) {
    failed++
    console.log('  ✗ ' + (err as Error).message)
  }
}

console.log(`\n[cover] 完成：写入 ${ok} · 失败 ${failed} · 目标 ${rows.length}`)
/** ⚠️ --id 单句模式没写出封面 ⇒ 非 0 退出，管理台才会在任务日志里报出来 */
if (oneId && ok === 0) process.exitCode = 2
if (!apply) console.log('[cover] 这是 dry-run；加 --apply 才会下载/上传/写库')
