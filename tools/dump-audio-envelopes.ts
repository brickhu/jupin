#!/usr/bin/env node
/**
 * ⭐ 给标准音算**响度包络**（跟着声音明暗的底部光用）。
 *
 *   docker compose exec -T api npx tsx tools/dump-audio-envelopes.ts
 *
 * ## 做什么
 * 把 `content/audio/<id>.mp3` 解码成 PCM，按 `FRAME_MS` 算 RMS，归一化到 0–1，
 * 合并进已有的 `content/audio/<id>.json`（那份文件已经有逐词时间戳 `items`）。
 *
 * ## 为什么是"合并"而不是新文件
 * 播放时客户端一次就能拿到「词从哪到哪 + 每一段多响」，不用为一个句子发两次请求。
 *
 * ## 归一化
 * ⚠️ 用**95 分位**而不是最大值：一次爆音（开口那下）会把整句压暗。
 */
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => void }
loadEnv('local')

const ROOT = resolve(import.meta.dirname, '..')
const FRAME_MS = 100
const APPLY = process.argv.includes('--apply')
const BASE = process.env.AUDIO_BASE_URL ?? 'http://localhost:3000'

interface Card {
  articleId: string
  audio: { full: string } | null
}

async function listCards(): Promise<Card[]> {
  const res = await fetch(BASE + '/api/articles?limit=100')
  if (!res.ok) throw new Error('拉句库失败：HTTP ' + res.status)
  const body = (await res.json()) as { data?: { items?: Card[] } }
  return body.data?.items ?? []
}

function pcmOf(file: string): Promise<Buffer> {
  return new Promise((resolveP, reject) => {
    execFile(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'],
      { maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' },
      (err, stdout) => (err ? reject(err) : resolveP(stdout as unknown as Buffer)),
    )
  })
}

async function levelsOf(file: string): Promise<number[]> {
  const pcm = await pcmOf(file)
  const count = pcm.length >> 1
  const per = Math.round((16000 * FRAME_MS) / 1000)
  const rms: number[] = []
  for (let start = 0; start < count; start += per) {
    let sum = 0
    const end = Math.min(count, start + per)
    for (let i = start; i < end; i++) {
      const v = pcm.readInt16LE(i * 2) / 32768
      sum += v * v
    }
    rms.push(Math.sqrt(sum / Math.max(1, end - start)))
  }
  const sorted = [...rms].sort((a, b) => a - b)
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
  const scale = p95 > 0 ? p95 : Math.max(...rms, 1e-6)
  return rms.map((v) => Math.round(Math.min(1, v / scale) * 100) / 100)
}

async function main(): Promise<void> {
  const cards = await listCards()
  const dirs = [resolve(ROOT, 'content/audio'), resolve(ROOT, '.uploads/content/audio')]
  let written = 0
  let missing = 0

  for (const c of cards) {
    if (!c.audio) {
      missing++
      continue
    }
    const id = c.articleId

    /** json 和 mp3 可能分别落在两个目录（content 只有 json，mp3 在 uploads 卷里） */
    const jsonDirs: string[] = []
    let items: unknown = null
    for (const d of dirs) {
      try {
        const parsed = JSON.parse(await readFile(resolve(d, id + '.json'), 'utf8')) as { items?: unknown }
        if (Array.isArray(parsed.items)) {
          jsonDirs.push(d)
          if (items === null) items = parsed.items
        }
      } catch {
        /* 这个目录没有 */
      }
    }
    if (jsonDirs.length === 0 || items === null) {
      missing++
      continue
    }

    let mp3 = ''
    for (const d of dirs) {
      try {
        await readFile(resolve(d, id + '.mp3'))
        mp3 = resolve(d, id + '.mp3')
        break
      } catch {
        /* 找下一个 */
      }
    }
    if (!mp3) {
      missing++
      continue
    }

    let levels: number[]
    try {
      levels = await levelsOf(mp3)
    } catch {
      missing++
      continue
    }

    const next = { items, frameMs: FRAME_MS, levels }
    if (APPLY) {
      for (const d of jsonDirs) await writeFile(resolve(d, id + '.json'), JSON.stringify(next) + '\n')
    }
    written++
  }
  console.log('[envelope] ' + (APPLY ? '写入 ' : '可写 ') + written + ' 句 / 缺素材 ' + missing + (APPLY ? '' : '（预演，加 --apply 才写）'))
}

void main().catch((err) => {
  console.error((err as Error).message)
  process.exitCode = 1
})
