/**
 * ⭐ **一句的全部可播文件**（`articles.audios`）—— 唯一读写入口。
 *
 * 口径（2026-12-08 用户定）：
 *   · 一个可播文件 = 一条记录（`{ voice, key, durationMs, timing }`）；
 *   · **逐词时间戳 + 响度包络挂在这条记录上** —— 谁在念，就用谁的时间戳；
 *   · `voice` 是 TTS 引擎音色 id（`Betty_v3.1` / `Eric_v3.1`），不是口音标签。
 *
 * ⚠️ 为什么是 JSON 列而不是子表：同类集合、读详情只读一行、写入只有管理台。
 *    将来真要"按音色查全库"再升表（设计稿 v4 §3）。
 */
import { eq } from 'drizzle-orm'
import {
  DEFAULT_LANG,
  defaultVoiceOf,
  normalizeLang,
  voiceOf,
  type ArticleAudioRecord,
  type AudioTiming,
  type LangTag,
} from '@jushuo/shared'

import { db } from '../db'
import { articles } from '../db/schema'
import { readStaticFile } from './content'
import { getStorage } from '../storage'
import { normalizeTiming } from './article-timing'
import { audioKeyOf } from './standard-audio'

/** 把列值规范成记录数组：丢掉没有 voice / key 的脏项，去重（同一音色只留一条） */
export function audiosOf(column: unknown): ArticleAudioRecord[] {
  const raw = Array.isArray(column) ? column : []
  const out: ArticleAudioRecord[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const r = (item ?? {}) as Record<string, unknown>
    const voice = typeof r.voice === 'string' ? r.voice.trim() : ''
    const key = typeof r.key === 'string' ? r.key.trim() : ''
    if (!voice || !key || seen.has(voice)) continue
    seen.add(voice)
    const ms = Number(r.durationMs)
    out.push({
      voice,
      key,
      durationMs: Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null,
      timing: normalizeTiming(r.timing) as AudioTiming | null,
    })
  }
  return out
}

/** 读一条句子的全部音频记录（不存在 / 空 = []） */
export async function readAudios(articleId: string): Promise<ArticleAudioRecord[]> {
  const [row] = await db
    .select({ audios: articles.audios })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  return audiosOf(row?.audios)
}

/**
 * ⭐ 选中**会被播放的那一条**：
 *   ① 用户选的音色（B138 才有人传）→ ② 该语言默认音色 → ③ 任意一条。
 * ⚠️ 这条顺序只在这里定义一次；服务端各处不要自己写"us 优先"。
 */
export function pickAudio(
  audios: readonly ArticleAudioRecord[],
  voice?: string | null,
  lang: string = DEFAULT_LANG,
): ArticleAudioRecord | null {
  if (audios.length === 0) return null
  const wanted = typeof voice === 'string' ? voice.trim() : ''
  if (wanted) {
    const hit = audios.find((a) => a.voice === wanted)
    if (hit) return hit
  }
  const tag: LangTag = normalizeLang(lang) ?? DEFAULT_LANG
  const fallback = defaultVoiceOf(tag)
  return audios.find((a) => a.voice === fallback) ?? audios[0] ?? null
}

/**
 * 写/替换一条音色记录（读改写；管理台单线程写入，可接受）。
 * @returns 写入后的记录；行不存在 / 没有 key 时 null
 */
export async function writeAudio(
  articleId: string,
  voice: string,
  patch: { key?: string; durationMs?: number | null; timing?: AudioTiming | null },
): Promise<ArticleAudioRecord | null> {
  const id = typeof voice === 'string' ? voice.trim() : ''
  if (!id) return null
  const [row] = await db
    .select({ audios: articles.audios })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  if (!row) return null
  const list = audiosOf(row.audios)
  const at = list.findIndex((a) => a.voice === id)
  const prev = at >= 0 ? list[at]! : null
  const next: ArticleAudioRecord = {
    voice: id,
    key: patch.key ?? prev?.key ?? '',
    durationMs: patch.durationMs !== undefined ? patch.durationMs : (prev?.durationMs ?? null),
    timing: patch.timing !== undefined ? patch.timing : (prev?.timing ?? null),
  }
  if (!next.key) return null
  if (at >= 0) list[at] = next
  else list.push(next)
  await db.update(articles).set({ audios: list }).where(eq(articles.id, articleId))
  return next
}

/** 写逐词时间戳（保留该条已有的包络） */
export async function saveAudioTiming(
  articleId: string,
  voice: string,
  raw: unknown,
): Promise<ArticleAudioRecord | null> {
  const incoming = normalizeTiming(raw)
  if (!incoming) return null
  const audios = await readAudios(articleId)
  const prev = audios.find((a) => a.voice === voice)
  const next: AudioTiming =
    incoming.levels?.length || !prev?.timing?.levels?.length
      ? incoming
      : { ...incoming, frameMs: prev.timing.frameMs, levels: prev.timing.levels }
  const record = await writeAudio(articleId, voice, { timing: next })
  return record && record.timing ? record : record
}

/** 只更新响度包络（保留该条已有的 items） */
export async function saveAudioEnvelope(
  articleId: string,
  voice: string,
  envelope: { frameMs: number; levels: number[] },
): Promise<ArticleAudioRecord | null> {
  const clean = normalizeTiming({ items: [{ startMs: 0, endMs: 1 }], ...envelope })
  if (!clean?.levels?.length) return null
  const audios = await readAudios(articleId)
  const prev = audios.find((a) => a.voice === voice)
  const timing: AudioTiming = {
    items: prev?.timing?.items ?? [],
    frameMs: clean.frameMs,
    levels: clean.levels,
  }
  return writeAudio(articleId, voice, { timing })
}

/** 这一条音频的字节：先盘上（本机联调）再对象存储（云端） */
export async function readAudioBytes(record: ArticleAudioRecord): Promise<Uint8Array | null> {
  const fromDisk = await readStaticFile(record.key)
  if (fromDisk) return fromDisk
  try {
    return await getStorage().get(record.key)
  } catch {
    return null
  }
}

/** 某音色在这个语言下的对象存储 key（规则与旧列一致：us=.mp3 / uk=.uk.mp3） */
export function audioKeyOfVoice(articleId: string, voice: string): string {
  return audioKeyOf(articleId, voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us')
}
