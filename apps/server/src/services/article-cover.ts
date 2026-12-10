/**
 * ⭐ **句子封面**（`articles.cover`）—— 我们自己的静态存储，不依赖第三方图床。
 *
 * 生产链路：本地内容机从 Pixabay/Pexels 下载 → 管理接口把 full/thumb 两档传进来 →
 * 这里写对象存储 + 写 `articles.cover`。运行时只按 key 给客户端地址。
 *
 * ⚠️ 为什么 cover 不走 `content/articles/*.json`：正文是**内容文件**，而封面是
 *    "分发资源 + 署名元数据"，跟音频一样属于对象存储侧；库里有行、桶里有图。
 */
import { eq } from 'drizzle-orm'
import type { ArticleCover, ArticleCoverRecord } from '@jushuo/shared'

import { db } from '../db'
import { articles } from '../db/schema'
import { env } from '../env'
import { getStorage } from '../storage'
import { fileIdOf } from './standard-audio'

/** 对象存储里的前缀 —— 与 content/cover 目录一致 */
const KEY_PREFIX = 'content/cover'

/** 原图 / 缩略图的 key —— 与盘上相对路径逐字一致 */
export function coverKeyOf(articleId: string, thumb = false): string {
  return `${KEY_PREFIX}/${articleId}${thumb ? '.thumb' : ''}.jpg`
}

/** 一条 cover 记录 → 客户端可用地址（local 走 /media，cloud 走 fileID） */
export function coverViewOf(record: ArticleCoverRecord | null): ArticleCover | null {
  if (!record || !record.key || !record.thumbKey) return null
  const fullFile = record.key.slice(record.key.lastIndexOf('/') + 1)
  const thumbFile = record.thumbKey.slice(record.thumbKey.lastIndexOf('/') + 1)
  const http = {
    url: `/media/covers/${fullFile}`,
    thumbUrl: `/media/covers/${thumbFile}`,
    kind: 'http' as const,
  }
  const base = {
    width: record.width,
    height: record.height,
    color: record.color,
    alt: record.alt,
    pageUrl: record.pageUrl,
    photographer: record.photographer,
    source: record.source,
    cacheKey: String(record.updatedAt ?? 0) + ':' + record.key,
  }
  if (env.STORAGE === 'local') return { ...base, ...http }
  const full = fileIdOf(record.key)
  const thumb = fileIdOf(record.thumbKey)
  return full && thumb ? { ...base, url: full, thumbUrl: thumb, kind: 'cloud' } : { ...base, ...http }
}

/** 写封面记录（图片字节由调用方先 put 进对象存储） */
export async function writeCover(articleId: string, record: ArticleCoverRecord): Promise<void> {
  await db.update(articles).set({ cover: record }).where(eq(articles.id, articleId))
}

/**
 * 存封面：两档图片进对象存储 + 写行。
 * ⚠️ 顺序是**先传图、后写行**：反过来会出现"行里有 cover、桶里没图"的坏状态。
 */
export async function storeCover(
  articleId: string,
  full: Uint8Array,
  thumb: Uint8Array,
  meta: Omit<ArticleCoverRecord, 'key' | 'thumbKey'>,
): Promise<ArticleCoverRecord> {
  const key = coverKeyOf(articleId)
  const thumbKey = coverKeyOf(articleId, true)
  const storage = getStorage()
  await storage.put(key, full)
  await storage.put(thumbKey, thumb)
  const record: ArticleCoverRecord = { ...meta, key, thumbKey, updatedAt: Date.now() }
  await writeCover(articleId, record)
  return record
}
