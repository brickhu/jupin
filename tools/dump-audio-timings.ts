#!/usr/bin/env node
/**
 * ⭐ 把**标准音的逐词时间戳**落成文件（跟着原声逐词高亮用）。
 *
 *   docker compose exec -T api npx tsx tools/dump-audio-timings.ts
 *
 * ## 为什么要有它
 * 标准音只有 mp3 + 总时长，**没有逐词时间**；而 FishAudio 合成时**本来就返回了对齐数据**
 * （每个词的 start/end，秒）。把它落成 `content/<id>.json` 之后：
 *   · 服务端 `GET /api/article/{id}/timing` 读它；
 *   · 客户端按真实时间点高亮（不再按词长均摊估算）。
 *
 * ## 成本
 * ⚠️ `synthesize()` 默认走**磁盘缓存**（同文本 + 同模型 + 同音色）⇒ 已经生成过的句子
 *    **不会重新调用引擎**。只有缓存里没有的句子才会真的花钱。
 *
 * ## 产物
 *   content/audio/<id>.json        （repo / 挂载目录）
 *   .uploads/content/audio/<id>.json  （本地对象存储；媒体与接口都读得到）
 * 形如 `{ "items": [{ "startMs": 120, "endMs": 460 }, …] }`，**逐词、与 plainWordsOf 对齐**。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { plainWordsOf } from '../packages/shared/src/tokenize'

import { synthesize } from './pipeline/src/lib/fishaudio'

const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => void }
loadEnv('local')

const BASE = process.env.AUDIO_BASE_URL ?? 'http://localhost:3000'
const APPLY = process.argv.includes('--apply')
const UPLOADS = resolve(process.cwd(), '.uploads')

interface Card {
  articleId: string
  text: string
  audio: { full: string } | null
}

async function listCards(): Promise<Card[]> {
  const res = await fetch(BASE + '/api/articles?limit=100')
  if (!res.ok) throw new Error('拉句库失败：HTTP ' + res.status)
  const body = (await res.json()) as { data?: { items?: Card[] } }
  return body.data?.items ?? []
}

async function main(): Promise<void> {
  const cards = (await listCards()).filter((c) => c.text && c.audio)
  console.log('[timing] 待处理 ' + cards.length + ' 句')

  let made = 0
  let skipped = 0
  let failed = 0
  for (const card of cards) {
    const words = plainWordsOf(card.text)
    try {
      const out = await synthesize(card.text)
      const segs = out.alignment.segments
      /**
       * ⚠️ 对齐段数必须与本地切词一一对应（`alignToWords` 就是为了这个）。
       *    对不上宁可跳过 —— 错位的逐词高亮比没有更糟。
       */
      if (segs.length !== words.length) {
        failed++
        console.warn('  ✗ ' + card.articleId + ' 对齐段数 ' + segs.length + ' ≠ 词数 ' + words.length)
        continue
      }
      const items = segs.map((s) => ({
        startMs: Math.max(0, Math.round(s.start * 1000)),
        endMs: Math.max(0, Math.round(s.end * 1000)),
      }))
      const json = JSON.stringify({ items }) + '\n'
      if (!APPLY) {
        skipped++
        continue
      }
      for (const dir of [resolve(process.cwd(), 'content/audio'), resolve(UPLOADS, 'content/audio')]) {
        await mkdir(dir, { recursive: true })
        await writeFile(resolve(dir, card.articleId + '.json'), json)
      }
      made++
      console.log('  ✓ ' + card.articleId + '  ' + items.length + ' 词' + (out.cached ? '（缓存）' : ''))
    } catch (err) {
      failed++
      console.error('  ✗ ' + card.articleId + '：' + (err as Error).message)
    }
  }
  console.log('[timing] 写入 ' + made + ' / 跳过 ' + skipped + ' / 失败 ' + failed)
  if (!APPLY) console.log('只预演，没有写文件。要写：加 --apply')
}

void main().catch((err) => {
  console.error((err as Error).message)
  process.exitCode = 1
})
