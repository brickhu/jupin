/**
 * ⭐ 标准音进对象存储 —— 内容侧唯一的「写」，以及「选哪条音频」的唯一口径。
 *
 * ⚠️⚠️ 为什么必须写到对象存储，而不是让服务端从仓库里读文件回吐：
 *   · **云托管通道下没有可用的 URL**（callContainer 不拼地址），而 InnerAudioContext 只认 URL；
 *   · 对象存储是小程序 `wx.cloud.getTempFileURL` 就能换址的地方，不需要下载域名白名单。
 *
 * ⚠️ 盘上（content/audio/）的那一份仍然保留：它是源文件，对象存储只是分发副本。
 *
 * ⚠️ 2026-12-08 起，音频与「逐词时间戳 / 响度包络」一起存在 `articles.audios`：
 *    一行 = 一个音色（TTS 引擎音色 id）。本文件负责 key / fileID / 上传 / 挂载，
 *    记录本身的读写见 `article-audio.ts`。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { count, eq } from 'drizzle-orm'
import {
  DEFAULT_LANG,
  defaultVoiceOf,
  normalizeLang,
  profileOf,
  voiceOf,
  type ArticleAudioRecord,
} from '@jushuo/shared'

import { db } from '../db'
import { articles } from '../db/schema'
import { env } from '../env'
import { getStorage } from '../storage'
import { readStaticFile, resolveStaticRoot } from './content'
import { mp3DurationMs } from './mp3-duration'
import { audioKeyOfVoice, audiosOf, writeAudio } from './article-audio'

/** 对象存储里的前缀 —— 与 content/ 下的目录结构一一对应 */
const KEY_PREFIX = 'content/audio'

/** 口音（只用于推导 key；业务身份是音色 id，见 shared/voices.ts） */
export type AudioAccent = 'us' | 'uk'

/**
 * ⭐ 对象存储 key = 盘上相对路径（两者必须逐字一致）。
 *
 * ⚠️ 美音沿用老的 `{id}.mp3`（老句库那条就是美音，迁移 0078 只改列名不改文件名）；
 *    英音是 `{id}.uk.mp3`。
 */
export function audioKeyOf(articleId: string, accent: AudioAccent = 'us'): string {
  return accent === 'uk' ? `${KEY_PREFIX}/${articleId}.uk.mp3` : `${KEY_PREFIX}/${articleId}.mp3`
}

/** 音色 → key（`Eric_v3.1` = 英音；其余按美音） */
export function audioKeyOfVoiceId(articleId: string, voiceId: string): string {
  return audioKeyOf(articleId, voiceOf(voiceId)?.accent === 'uk' ? 'uk' : 'us')
}

/**
 * ⭐ 把 key 变成小程序能用的 **fileID**（`cloud://<环境ID>.<桶名>/<路径>`）。
 * ⚠️ 环境 ID 拿不到时返回 null（不拼一个错的）。
 */
export function fileIdOf(key: string): string | null {
  if (!env.WX_CLOUD_ENV_ID || !env.COS_BUCKET) return null
  return `cloud://${env.WX_CLOUD_ENV_ID}.${env.COS_BUCKET}/${key}`
}

/**
 * ⭐ 一条音频记录 → 客户端可播引用。
 *
 * ⚠️ 走不走云**只由 STORAGE 决定**，不能看 fileIdOf() 成不成功：
 *    `.env.local` 里也配了 WX_CLOUD_ENV_ID / COS_BUCKET，本机 fileIdOf() 一定成功；
 *    照着它判，本机会去云桶里找一条从来不存在的 key。
 * ⚠️ 本机走 `/media/` 公开路由（InnerAudioContext 不带 Authorization 头）。
 */
export function audioRefOf(record: { key: string }): { full: string; kind: 'cloud' | 'http' } | null {
  if (!record.key) return null
  const file = record.key.slice(record.key.lastIndexOf('/') + 1)
  const httpRef = { full: `/media/articles/${file}`, kind: 'http' as const }
  if (env.STORAGE === 'local') return httpRef
  const cloud = fileIdOf(record.key)
  return cloud ? { full: cloud, kind: 'cloud' } : httpRef
}

/**
 * ⭐ **存一条标准音**：写对象存储 → 把 key / 时长记进 `audios` 里对应音色的那条。
 *
 * ⚠️ 顺序：**先存对象、再记记录** —— 反过来会留下"库里有地址、点开没声音"的行。
 * ⚠️ 时长在这里量一次（这一刻手里就有字节）；量不出来存 null（不是 0）。
 * ⚠️ 由 `tools/admin` 在本机生成好 mp3 之后调用（服务端不转码）。
 */
export async function storeStandardAudio(
  articleId: string,
  bytes: Uint8Array,
  voiceId: string,
): Promise<{ audioKey: string }> {
  const key = audioKeyOfVoiceId(articleId, voiceId)
  await getStorage().put(key, bytes)
  const ms = mp3DurationMs(Buffer.from(bytes))
  const record = await writeAudio(articleId, voiceId, { key, durationMs: ms })
  if (!record) throw new Error('没有这一行句子：' + articleId)
  return { audioKey: key }
}

/**
 * ⭐⭐ **本机模式下：这个音色该不该有标准音** —— 判据只有"盘上有没有那个文件"。
 */
export function localStandardAudioKey(
  articleId: string,
  opts: { root?: string | null; exists?: (abs: string) => boolean } = {},
  accent: AudioAccent = 'us',
): string | null {
  const root = opts.root === undefined ? resolveStaticRoot() : opts.root
  if (!root) return null
  const key = audioKeyOf(articleId, accent)
  return (opts.exists ?? existsSync)(resolve(root, key)) ? key : null
}

/**
 * ⭐⭐ **本机模式下把盘上的标准音挂到 `audios` 上**（缺哪条补哪条，绝不覆盖已有记录）。
 *
 * ⚠️ 只在 `STORAGE=local` 时写：`audios` 的含义是「音频分发得出去」，
 *    云端必须等上传成功之后才写（提前写 ⇒ 客户端拿到指向空桶的 fileID）。
 *
 * 两个调用方：`db/seed-articles.ts`（批量补历史）与 `routes/admin.ts`（发布那一刻）。
 */
export async function attachLocalStandardAudio(articleId: string): Promise<string | null> {
  if (env.STORAGE !== 'local') return null
  const [row] = await db
    .select({ lang: articles.lang, audios: articles.audios })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  if (!row) return null
  const existing = new Set(audiosOf(row.audios).map((a) => a.voice))
  let attached: string | null = null
  for (const voice of profileOf(row.lang ?? DEFAULT_LANG).voices) {
    if (existing.has(voice)) continue
    const key = audioKeyOfVoiceId(articleId, voice)
    if (!localStandardAudioKey(articleId, {}, voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us')) continue
    await writeAudio(articleId, voice, { key, durationMs: null })
    attached = attached ?? key
  }
  return attached
}

export interface SeedAudioResult {
  uploaded: number
  skipped: number
  /** 盘上根本没有音频的文章 */
  missing: string[]
  /** 上传失败的文章（连同真实错误） */
  failed: { id: string; error: string }[]
}

const PUT_ATTEMPTS = 4
const PUT_BACKOFF_MS = [1_000, 3_000, 8_000]

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function describeError(err: unknown): string {
  const e = err as Error & { cause?: unknown }
  const cause = e?.cause
  const detail = cause instanceof Error ? cause.message : cause ? String(cause) : ''
  return (e?.message ?? String(err)) + (detail ? ` ← ${detail}` : '')
}

async function putWithRetry(
  storage: { put(key: string, data: Uint8Array): Promise<void> },
  key: string,
  bytes: Uint8Array,
  log: (msg: string) => void,
): Promise<void> {
  let lastErr: unknown
  for (let i = 0; i < PUT_ATTEMPTS; i++) {
    try {
      await storage.put(key, bytes)
      return
    } catch (err) {
      lastErr = err
      if (i < PUT_ATTEMPTS - 1) {
        const wait = PUT_BACKOFF_MS[i] ?? 8_000
        log(`[audio] 上传 ${key} 第 ${i + 1} 次失败，${wait}ms 后重试：${describeError(err)}`)
        await sleep(wait)
      }
    }
  }
  throw lastErr
}

/**
 * 幂等地把 `content/audio/**` 灌进对象存储，并把 key/时长记进 `audios`。
 *
 * ⚠️ 幂等靠探测"桶里有没有"，不逐个校验；单篇失败不连坐（错误进 out.failed）。
 */
export async function seedStandardAudio(
  log: (msg: string) => void = console.log,
): Promise<SeedAudioResult> {
  const out: SeedAudioResult = { uploaded: 0, skipped: 0, missing: [], failed: [] }
  const root = resolveStaticRoot()
  if (!root) {
    log('[audio] 找不到静态资源根目录，跳过标准音灌入')
    return out
  }

  const rows = await db.select().from(articles)
  const storage = getStorage()

  for (const row of rows) {
    /** 没有正文的草稿不灌（否则会灌一个孤儿音频） */
    if (!row.text || row.text.trim() === '') continue
    const lang = normalizeLang(row.lang) ?? DEFAULT_LANG
    const existing = new Set(audiosOf(row.audios).map((a) => a.voice))
    let any = false
    for (const voice of profileOf(lang).voices) {
      const accent: AudioAccent = voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us'
      const key = audioKeyOf(row.id, accent)
      const disk = resolve(root, key)
      if (!existsSync(disk)) continue
      any = true
      if (existing.has(voice) && (await storage.exists(key))) {
        out.skipped++
        continue
      }
      try {
        if (!(await storage.exists(key))) {
          const bytes = await readStaticFile(key)
          if (bytes) {
            await putWithRetry(storage, key, bytes, log)
            out.uploaded++
          }
        }
        const bytes = await readStaticFile(key)
        const ms = bytes ? mp3DurationMs(Buffer.from(bytes)) : null
        await writeAudio(row.id, voice, { key, durationMs: ms })
        log(`[audio] 已挂上 #${row.id}（${voice}）`)
      } catch (err) {
        const msg = describeError(err)
        out.failed.push({ id: row.id, error: msg })
        log(`[audio] ⚠️ #${row.id}（${voice}）灌入失败（其余继续）：${msg}`)
      }
    }
    if (!any) out.missing.push(row.id)
  }

  if (out.missing.length > 0) {
    log(`[audio] ⚠️ 这些文章盘上没有标准音，请先跑 pnpm content:audio：#${out.missing.join(', ')}`)
  }
  if (out.failed.length > 0) {
    log(`[audio] ⚠️ ${out.failed.length} 篇标准音灌入失败（真实错误见 /health 的 seedAudioError）`)
  }
  return out
}

/**
 * 深度自检：标准音这条链路到底通没通（库里的记录 / 桶里的文件 / 客户端拿到的引用）。
 */
export async function probeStandardAudio(sample = 3): Promise<Record<string, unknown>> {
  const rows = await db.select().from(articles).limit(sample)
  const storage = getStorage()
  const items: Record<string, unknown>[] = []

  for (const row of rows) {
    const records = audiosOf(row.audios)
    const selected = records[0]
    let exists: boolean | string = false
    if (selected) {
      try {
        exists = await storage.exists(selected.key)
      } catch (err) {
        exists = '探测失败: ' + (err as Error).message.slice(0, 120)
      }
    }
    const ref = selected ? audioRefOf(selected) : null
    items.push({
      id: row.id,
      voices: records.map((r) => r.voice),
      fileInBucket: exists,
      clientRef: ref ? ref.kind : '(null)',
    })
  }

  const [total] = await db.select({ n: count() }).from(articles)
  return { articles: Number(total?.n ?? 0), sample: items }
}
