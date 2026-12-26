/**
 * ⭐ jupin skill 的「待发布区」—— 生成完、还没写进任何环境的内容住在这里。
 *
 * 一条候选 = `.jupin/pending/<id>/` 里的 `record.json` + 音频 / 封面文件：
 *   · 该目录**在本机**，不是任何环境的 articles 表；发布由 admin 显式选择环境后才发生；
 *   · 记录里带齐发布所需的一切（正文 / 译文 / 难度 / 标签 / 词表 / instruction /
 *     两音色音频与 timing / 封面 meta），所以发布不依赖生成进程还在不在；
 *   · 每落一条都是**先写资产、最后原子写 record.json** —— 半成品目录不会被列出来。
 *
 * ⚠️ 本模块只管文件读写，**不调用 TTS / LLM / 网络**；
 *    生成在 `jupin-cli.ts`，发布在 admin server —— 三者都不会悄悄写别的环境。
 * ⚠️ id 必须是小写哈希（与 shared 的 articleIdOf 一致）：它同时是目录名，
 *    不合法 / 路径穿越一律拒绝。
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

import { ARTICLE_ID_LENGTH, normalizeAuthor } from '@jushuo/shared'
import type { ArticleLevel, ArticleStudy, ArticleTips, ArticleWordItem } from '@jushuo/shared'

import { ROOT } from '../../../env.mjs'
import type { TimingItem } from './word-timing'

export const PENDING_MODES = ['local', 'dev', 'prod'] as const
export type PendingMode = (typeof PENDING_MODES)[number]

export interface PendingAudio {
  voice: string
  accent: 'us' | 'uk'
  /** 相对该条目录的文件名（如 us.mp3）；调用方只从 record 里取，不接受外来路径 */
  file: string
  durationMs: number
  timing: TimingItem[]
}

/** 与 server 的 `/api/admin/articles/:id/cover` 所需 meta 同形 */
export interface PendingCoverMeta {
  source: 'pixabay' | 'pexels' | 'manual'
  width: number
  height: number
  color: string
  alt: string
  pageUrl: string
  photographer: { name: string; url: string }
  license: string
  query: string
}

export interface PendingCover {
  fullFile: string
  thumbFile: string
  meta: PendingCoverMeta
}

export interface PendingRecord {
  version: 1
  id: string
  text: string
  /** ⭐ 这句话是谁说的（句尾署名拆出来的；可空） */
  author: string | null
  translation: string
  lang: string
  difficulty: ArticleLevel | null
  /** ⭐ 新句是结构化知识点对象；旧草稿可能是旧数组 */
  tips: ArticleTips
  /**
   * ⭐ 句子知识点 v2（2026-12-26）：行内标记的 reading 原文 + pronunciation / grammar / lexis。
   *    新草稿只写这一份；旧草稿没有它（看 tips）。admin 还没接入前只在本地 / 预览里用。
   */
  study?: ArticleStudy
  tags: string[]
  instruction: string | null
  emphasis: string[]
  words: ArticleWordItem[]
  /** 旧草稿才有；v2 的读法已融进 `words[].after` / `pauseAfter`，不再写这份 */
  links?: string[]
  audios: PendingAudio[]
  cover: PendingCover
  createdAt: string
  /** 发布成功的时间戳（按环境）——失败不记，重试从草稿补齐 */
  publishes: Partial<Record<PendingMode, string>>
}

/** ⚠️ 跟着单次 skill 对话走，放在本地工程的 `.jupin/`；发布完会清理 */
export const DEFAULT_PENDING_DIR = resolve(ROOT, '.jupin', 'pending')

const ID_RE = new RegExp('^[0-9a-f]{' + ARTICLE_ID_LENGTH + '}$')

export function isPendingId(id: string): boolean {
  return ID_RE.test(id)
}

/** 只能是本目录里的一个普通文件名（不许路径分隔符 / 上跳） */
function safeAssetName(name: string): boolean {
  return name !== '' && name === basename(name) && !name.includes('\\') && name !== '.' && name !== '..'
}

function looksLikeRecord(v: unknown, id: string): v is PendingRecord {
  if (!v || typeof v !== 'object') return false
  const r = v as Partial<PendingRecord>
  return (
    r.version === 1 &&
    r.id === id &&
    typeof r.text === 'string' &&
    Array.isArray(r.words) &&
    Array.isArray(r.audios) &&
    !!r.cover &&
    typeof r.createdAt === 'string'
  )
}

export function createPendingStore(baseDir: string = DEFAULT_PENDING_DIR) {
  const dirOf = (id: string): string => join(baseDir, id)
  const recordPathOf = (id: string): string => join(dirOf(id), 'record.json')

  return {
    /** 测试 / 排查用 */
    dir: baseDir,

    /** 一个候选的文件绝对路径；非法的 id 或文件名返回 null */
    assetPath(id: string, file: string): string | null {
      if (!isPendingId(id) || !safeAssetName(file)) return null
      return join(dirOf(id), file)
    },

    async list(): Promise<PendingRecord[]> {
      if (!existsSync(baseDir)) return []
      const names = await readdir(baseDir, { withFileTypes: true })
      const out: PendingRecord[] = []
      for (const ent of names) {
        if (!ent.isDirectory() || !isPendingId(ent.name)) continue
        const rec = await this.get(ent.name)
        if (rec) out.push(rec)
      }
      out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id.localeCompare(b.id)))
      return out
    },

    async get(id: string): Promise<PendingRecord | null> {
      if (!isPendingId(id)) return null
      try {
        const raw = JSON.parse(await readFile(recordPathOf(id), 'utf8')) as unknown
        if (!looksLikeRecord(raw, id)) return null
        /** 老记录的 author 可能缺省 —— 统一补成 null（没有署名），不让 undefined 漏进接口 */
        return { ...raw, author: normalizeAuthor(raw.author) }
      } catch {
        return null
      }
    },

    /** 原子写：先写 `.tmp` 再 rename，读方不会看到半截 JSON */
    async save(record: PendingRecord): Promise<void> {
      if (!isPendingId(record.id)) throw new Error('待发布 id 不合法：' + String(record.id))
      if (!looksLikeRecord(record, record.id)) throw new Error('待发布记录不完整（id / 必需字段缺失）')
      await mkdir(dirOf(record.id), { recursive: true })
      const tmp = recordPathOf(record.id) + '.tmp-' + process.pid + '-' + Date.now()
      await writeFile(tmp, JSON.stringify(record, null, 2) + '\n', 'utf8')
      await rename(tmp, recordPathOf(record.id))
    },

    /** 成功发布到某个环境后记一笔（只写时间戳，不写「已发布」的假状态） */
    async markPublished(id: string, mode: PendingMode, at: string = new Date().toISOString()): Promise<PendingRecord | null> {
      const rec = await this.get(id)
      if (!rec) return null
      rec.publishes = { ...rec.publishes, [mode]: at }
      await this.save(rec)
      return rec
    },

    async remove(id: string): Promise<boolean> {
      if (!isPendingId(id)) return false
      if (!existsSync(dirOf(id))) return false
      await rm(dirOf(id), { recursive: true, force: true })
      return true
    },
  }
}

export type PendingStore = ReturnType<typeof createPendingStore>
