import { createHash } from 'node:crypto'

import type { AudioRef, DictAudioRefs } from '@jushuo/shared'

import { env } from '../env'
import { fileIdOf, getStorage } from '../storage'
import type { ObjectStorage } from '../storage'

/**
 * ⭐⭐ **词典发音的静态存储**（用户 2026-12-14 定）——
 *    第一次查词时从有道拉一次，写进**我们自己的对象存储**；之后播我们的副本。
 *
 * 为什么要这样做：
 *   · 有道是第三方、无 SLA 的公开接口，挂了不能连"怎么念"都没有；
 *   · 发音文件很小（约 10–20KB/词），存一份成本可以忽略；
 *   · 与标准音同一套对象存储 / fileID / `ensureLocalAudio` 播放链路，
 *     云端不用再配 downloadFile 域名，本机走 `/media/dict-audio/...`。
 *
 * ⚠️ **key 用 hash，不用原词**：词里可能有撇号 / 连字符 / 超长，
 *    直接拼进对象 key 会让 URL、文件系统、COS 各有一套转义规则。
 * ⚠️ 数据库只存 key（`dict_entries.audio_us_key` / `audio_uk_key`），
 *    不存 URL —— 云端是 `cloud://`、本机是 `/media/...`，由这里统一翻译。
 * ⚠️ 同一进程内并发的同 key 请求共用一个 Promise，避免两次拉取/两次上传。
 */

const YOUDAO_VOICE = 'https://dict.youdao.com/dictvoice'
const ACQUIRE_TIMEOUT_MS = 8_000
const KEY_PREFIX = 'dict-audio'
const HASH_LEN = 24

export type DictAccent = 'us' | 'uk'

/** `dict-audio/<hash>.mp3` —— 同一个词、同一个口音永远同一个 key */
export function dictAudioKeyOf(word: string, accent: DictAccent): string {
  const hash = createHash('sha256')
    .update(String(word ?? '') + ':' + accent)
    .digest('hex')
    .slice(0, HASH_LEN)
  return `${KEY_PREFIX}/${hash}.mp3`
}

/** key → 文件名（媒体路由用） */
export function dictAudioFileOf(key: string): string {
  return key.slice(key.lastIndexOf('/') + 1)
}

/**
 * key → 客户端可播引用。
 * · 本机：`/media/dict-audio/<file>`（公开字节流，InnerAudioContext 不带鉴权头）
 * · 云端：`cloud://` fileID（`ensureLocalAudio` 用云开发通道换址/下载，免域名）
 */
export function dictAudioRefOfKey(key: string | null | undefined): AudioRef | null {
  const k = String(key ?? '').trim()
  if (!k) return null
  const file = dictAudioFileOf(k)
  if (env.STORAGE === 'local') return { full: '/media/dict-audio/' + file, kind: 'http' }
  const id = fileIdOf(k)
  return id ? { full: id, kind: 'cloud' } : null
}

export function dictAudioRefsOfKeys(
  usKey: string | null | undefined,
  ukKey: string | null | undefined,
): DictAudioRefs {
  return { us: dictAudioRefOfKey(usKey), uk: dictAudioRefOfKey(ukKey) }
}

export interface AcquireDictAudioOptions {
  /** 测试注入；默认 `getStorage()` */
  storage?: ObjectStorage
  /** 测试注入；默认全局 `fetch` */
  fetcher?: typeof fetch
}

/** 同一进程内同 key 只拉一次 */
const inflight = new Map<string, Promise<string | null>>()

/**
 * ⭐ 确保一个词的某个口音**已经在我们自己的存储里**，返回 key；拿不到返回 null。
 *
 * 只在该词**还没有 key** 时调用；内部仍会先 `exists` 一次 ——
 * 覆盖"上次上传成功但数据库 key 没写成"的极小窗口。
 */
export async function acquireDictAudio(
  word: string,
  accent: DictAccent,
  opts: AcquireDictAudioOptions = {},
): Promise<string | null> {
  const key = dictAudioKeyOf(word, accent)
  const running = inflight.get(key)
  if (running) return running

  const task = (async (): Promise<string | null> => {
    const storage = opts.storage ?? getStorage()
    const fetcher = opts.fetcher ?? fetch
    try {
      if (await storage.exists(key)) return key
      const type = accent === 'uk' ? 2 : 1
      const res = await fetcher(
        YOUDAO_VOICE + '?audio=' + encodeURIComponent(word) + '&type=' + type,
        {
          headers: { Accept: 'audio/mpeg', 'User-Agent': 'Mozilla/5.0 (jushuo dictionary)' },
          signal: AbortSignal.timeout(ACQUIRE_TIMEOUT_MS),
        },
      )
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const contentType = res.headers.get('content-type') ?? ''
      if (!/audio/i.test(contentType)) throw new Error('不是音频：' + contentType)
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.byteLength === 0) throw new Error('空音频')
      await storage.put(key, bytes)
      return key
    } catch (err) {
      console.warn(
        '[dict-audio] 取发音失败（' + word + '/' + accent + '）：' + (err as Error)?.message,
      )
      return null
    }
  })()

  inflight.set(key, task)
  try {
    return await task
  } finally {
    inflight.delete(key)
  }
}

/**
 * ⭐ 补齐一条词条的英美发音：已有 key 直接用，缺的现场拉。
 *
 * 返回 `refs`（给接口）与 `keys`（给调用方写库）；`changed` = 是否新增了 key。
 * 两个口音**并行**拉，常见词总共约 20–40KB。
 */
export async function acquireDictAudioRefs(
  word: string,
  keys: { us: string | null | undefined; uk: string | null | undefined },
  opts: AcquireDictAudioOptions = {},
): Promise<{ refs: DictAudioRefs; keys: { us: string | null; uk: string | null }; changed: boolean }> {
  const [usKey, ukKey] = await Promise.all([
    keys.us ? Promise.resolve(keys.us) : acquireDictAudio(word, 'us', opts),
    keys.uk ? Promise.resolve(keys.uk) : acquireDictAudio(word, 'uk', opts),
  ])
  const next = { us: usKey ?? null, uk: ukKey ?? null }
  return {
    refs: dictAudioRefsOfKeys(next.us, next.uk),
    keys: next,
    changed: next.us !== (keys.us ?? null) || next.uk !== (keys.uk ?? null),
  }
}
