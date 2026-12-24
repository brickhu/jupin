/**
 * ⭐ 句子封面生产：LLM 出检索词 → Pixabay / Pexels 搜图 → 本地下载并压两档。
 *
 * 这里只生产「字节 + meta」，**不写任何环境**：
 *   · jupin skill 把它存在 content/pending/<id>/，等 admin 发布时再上传；
 *   · tools/fetch-covers.ts 仍负责历史句子的补封面 / 上传。
 * 两条入口共用这一份选图规则，别再各写一套。
 *
 * ⚠️ 图库 CDN（Cloudflare）会按 TLS 指纹拒掉 Node 的 fetch（直接 429，即使带 UA），
 *    所以下载走系统 curl；超时 / 失败退出码都由它负责。
 * ⚠️ 图片是**本地下载后上传**的：运行时绝不依赖第三方图床。
 */

import { readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

import type { ArticleCoverRecord } from '@jushuo/shared'

import { chatJson } from './llm'

export type CoverMeta = Omit<ArticleCoverRecord, 'key' | 'thumbKey'>

export interface CoverHit {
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

export interface CoverQueryPlan {
  query: string
  alt: string
}

export interface CoverSubject {
  text: string | null | undefined
  translation: string | null | undefined
  tags: string[] | null | undefined
}

export interface CoverArtifact {
  full: Uint8Array
  thumb: Uint8Array
  meta: CoverMeta
}

export interface CoverArtOptions {
  pixabayKey?: string
  pexelsKey?: string
  /** dry-run / 人工指定检索词用 */
  forcedQuery?: string
  /** 本次运行已经用过的图（pageUrl）：避免多条句子拿到同一张背景 */
  usedPages?: Set<string>
}

/** 目标尺寸：全图宽 ≤ 1920（手机整屏背景足够；再大只是浪费流量） */
const MAX_FULL_WIDTH = 1920
/** 单张全图上限（超过就认为选错了尺寸，宁可不写） */
const MAX_FULL_BYTES = 3 * 1024 * 1024
/** 边缘密度上限：超过就是「花/纹理/水花」这类高信息量图，不要 */
const MAX_EDGE = 35

/**
 * 读 JPEG 的 SOF 尺寸（不引三方依赖，只扫 marker）。
 * ⚠️ 图库返回的 `imageWidth/imageHeight` 是**原图**，不是我们下载那一档的尺寸；
 *    写进 cover 的必须是**实际下载件**的宽高，否则前端按错误比例留位。
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return { width: 0, height: 0 }
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++
      continue
    }
    const marker = bytes[i + 1]
    if (marker === 0xd8 || marker === 0xd9) {
      i += 2
      continue
    }
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!
    if (marker! >= 0xc0 && marker! <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5]! << 8) | bytes[i + 6]!, width: (bytes[i + 7]! << 8) | bytes[i + 8]! }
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
const CALM_TAG = /\b(minimal|minimalist|calm|quiet|empty|simple|plain|fog|mist|soft|silhouette|negative space|clean)\b/i
const ATMOS_TAG = /\b(fog|foggy|mist|misty|dusk|twilight|dawn|sunset|sunrise|rain|rainy|shadow|shadows|light|cinematic|moody|atmospheric|dramatic|golden hour|silhouette|dark)\b/i
const STYLE_TAG = /\b(film|cinematic|muted|desaturated|cold|warm|golden hour|silhouette|fog|mist|atmospheric|dramatic|dark|negative space)\b/i

/**
 * 给候选图打分（不是硬筛）：越像"抽象背景"分越高，出现人物/杂乱物体直接淘汰。
 * ⭐ 图库的 tags 顺序不可靠，取**最高分**而不是第一条。
 */
export function cleanScore(tags: string): number {
  if (!tags) return -1
  if (PEOPLE_TAG.test(tags)) return -1
  let score = 0
  if (STYLE_TAG.test(tags)) score += 4
  if (ATMOS_TAG.test(tags)) score += 3
  if (CALM_TAG.test(tags)) score += 1
  return score
}

async function searchPixabay(query: string, key: string): Promise<CoverHit | null> {
  const u = new URL('https://pixabay.com/api/')
  u.searchParams.set('key', key)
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
  const best = scored[0]
  const hit = best && best.score >= 0 ? best.h : null
  if (!hit) return null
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

async function searchPexels(query: string, key: string): Promise<CoverHit | null> {
  const u = new URL('https://api.pexels.com/v1/search')
  u.searchParams.set('query', query)
  u.searchParams.set('orientation', 'landscape')
  u.searchParams.set('per_page', '10')
  const res = await fetch(u.toString(), { headers: { Authorization: key } })
  if (!res.ok) throw new Error('Pexels HTTP ' + res.status)
  const body = (await res.json()) as {
    photos?: Array<{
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
  const best = scored[0]
  const hit = best && best.score >= 0 ? best.p : null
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
  'random',
  'abstract background',
]

async function search(query: string, opts: CoverArtOptions): Promise<CoverHit | null> {
  for (const q of [query, ...FALLBACK_QUERIES]) {
    const hit = opts.pixabayKey
      ? await searchPixabay(q, opts.pixabayKey)
      : opts.pexelsKey
        ? await searchPexels(q, opts.pexelsKey)
        : null
    if (hit && !(opts.usedPages?.has(hit.pageUrl) ?? false)) return hit
  }
  return null
}

/**
 * ⭐ 画面检索词由模型从**句子内容**里出；分类不再拼氛围词。
 *    （2026-12-10：用户定「句子决定拍什么」。）
 */
export async function planCoverQuery(row: CoverSubject): Promise<CoverQueryPlan> {
  const plan = await chatJson<CoverQueryPlan>([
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

/** 本地图片处理脚本（缩宽 + 压 JPEG） */
const ASSET_DIR = process.env.JUPIN_ASSET_DIR || resolve(process.cwd(), 'assets')
const COVER_SCRIPT = resolve(ASSET_DIR, 'cover-image.py')
const METRICS_SCRIPT = resolve(ASSET_DIR, 'cover-metrics.py')

/**
 * 本地只做「**居中裁成 1:1 正方形** + 缩到目标边长 + 压 JPEG」，**不模糊**：
 * 干净靠"选图"保证（只选 gradient/abstract 背景），不靠后期糊掉。
 * ⚠️ 封面只在首页句子屏做全屏背景：竖屏按高度铺满、横向居中裁 —— 所以存的就是正方形。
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

/**
 * 给一句候选产出一张封面（两档 JPEG + meta）；没搜到 / 无图库 key 返回 null。
 * ⚠️ 这里**不上传、不写环境**：调用方自己决定存到 pending 还是上传。
 * ⚠️ 目标图偏复杂时，换一次随机兜底；仍偏复杂就接受，保证有封面。
 */
export async function generateCoverArt(row: CoverSubject, opts: CoverArtOptions): Promise<CoverArtifact | null> {
  if (!opts.pixabayKey && !opts.pexelsKey) return null
  const plan = opts.forcedQuery ? { query: opts.forcedQuery, alt: '' } : await planCoverQuery(row)
  const query = opts.forcedQuery ? opts.forcedQuery : plan.query
  let hit = await search(query, opts)
  if (!hit) return null

  let raw = await download(hit.fullUrl)
  let full = await processCover(raw, 1280, 86)
  let edge = await imageEdge(full)
  if (edge > MAX_EDGE) {
    const fb = await search('random', opts)
    if (fb && fb.pageUrl !== hit.pageUrl) {
      try {
        raw = await download(fb.fullUrl)
        const f2 = await processCover(raw, 1280, 86)
        const e2 = await imageEdge(f2)
        if (e2 < edge) {
          hit = fb
          full = f2
          edge = e2
        }
      } catch {
        // 随机兜底下载失败就沿用原图
      }
    }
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
  opts.usedPages?.add(hit.pageUrl)
  return {
    full,
    thumb,
    meta: {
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
  }
}
