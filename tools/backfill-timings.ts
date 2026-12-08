#!/usr/bin/env node
/**
 * ⭐ **回填逐词时间戳**（`articles.timing.items`）—— **不重新合成、不花钱**。
 *
 * ## 为什么需要它
 * 对齐数据（每个词的起止）只在 TTS 合成那一刻存在。管理台在 2026-12-08 之前
 * **从来没把它入库**（那是 B132 修的），所以那批句子播放时逐词高亮只能按词数等分 ——
 * 用户听到/看到的就是「老句子能对上、新上的跟不上」。
 *
 * ## 数据从哪来
 * 只有一处：**本机的 Qwen 磁盘缓存**（`tools/pipeline/data/cache/qwen`）。
 * 命中 = 这条音频就是那次合成的产物（`produceStandardAudio` 走缓存时写的就是它），
 * 时间戳与线上音频同源。**没命中就老实报出来，绝不调引擎** ——
 * 那是按量计费的动作，要人决定（管理台对该句点「重新生成标准音」）。
 *
 * ## 两道防错
 * · 对齐段数必须与 `plainWordsOf(text)` 相等（对不上说明切词规则变了，宁可不上报）；
 * · 缓存里那次合成的时长必须与库里这一句的时长对得上（差 >200ms ⇒ 不是同一条音频）。
 *
 * 用法（默认只报告；`--apply` 才真的写）：
 *
 *     npx tsx tools/backfill-timings.ts --env dev
 *     npx tsx tools/backfill-timings.ts --env dev --apply
 *
 * 环境变量：`ADMIN_TOKEN`、`ADMIN_API_URL`（`tools/env.mjs` 按 `--env` 载入 `.env.<env>`）。
 */
import { readCachedAlignment, voiceOfAccent } from './pipeline/src/lib/qwen-tts'
import { timingItemsOf } from './pipeline/src/lib/word-timing'

interface EnvConfig {
  ADMIN_API_URL?: string
  ADMIN_TOKEN?: string
}
const { loadEnv } = (await import('./env.mjs')) as { loadEnv: (mode?: string) => EnvConfig }

const args = process.argv.slice(2)
const envArg = args.find((a) => a.startsWith('--env=')) ?? (args.includes('--env') ? args[args.indexOf('--env') + 1] : '')
const envName = (envArg || 'local').replace(/^--env=/, '')
const apply = args.includes('--apply')

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}

interface Card {
  articleId: string
}
interface Detail {
  audio: { full: string; durationMs: number | null; timing: { items?: unknown[] } | null } | null
}

async function getJson<T>(path: string, auth = false): Promise<T> {
  const res = await fetch(base + path, { headers: auth ? { Authorization: 'Bearer ' + token } : {} })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  const body = (await res.json()) as { data?: T }
  return body.data as T
}

const list = (await getJson<{ items: Card[] }>('/api/articles?limit=100')).items ?? []
console.log(`[timing] 目标 ${base} · ${list.length} 句 · ${apply ? '写入' : '只报告'}`)

let written = 0
let skipped = 0
let noCache = 0
let mismatch = 0

for (const card of list) {
  const id = card.articleId
  let detail: Detail
  try {
    detail = await getJson<Detail>('/api/article/' + encodeURIComponent(id))
  } catch (err) {
    console.log(`  ✗ ${id} 读详情失败：${(err as Error).message}`)
    continue
  }
  const audio = detail.audio
  if (!audio) {
    skipped++
    continue
  }
  if (Array.isArray(audio.timing?.items) && audio.timing!.items!.length > 0) {
    skipped++
    continue
  }

  /** 端侧播放的是哪条口音：美音优先，没有美音才是英音（与 standardAudioOf 一致） */
  const accent: 'us' | 'uk' = String(audio.full).endsWith('.uk.mp3') ? 'uk' : 'us'

  let row: { text?: string; instruction?: string | null }
  try {
    row = await getJson<{ text?: string; instruction?: string | null }>('/api/admin/articles/' + id, true)
  } catch (err) {
    console.log(`  ✗ ${id} 读不到正文（管理接口）：${(err as Error).message}`)
    continue
  }
  const text = row.text ?? ''
  if (!text) {
    skipped++
    continue
  }

  const alignment = readCachedAlignment(text, { voice: voiceOfAccent(accent), instruction: row.instruction ?? null })
  if (!alignment) {
    noCache++
    console.log(`  - ${id} 无缓存（要对齐只能在管理台重生成标准音，按量计费）`)
    continue
  }
  const cachedMs = Math.round(alignment.audioDuration * 1000)
  const storedMs = Number(audio.durationMs) || 0
  if (storedMs > 0 && Math.abs(cachedMs - storedMs) > 200) {
    mismatch++
    console.log(`  ! ${id} 缓存那次合成 ${cachedMs}ms ≠ 线上音频 ${storedMs}ms（不是同一条音频，跳过）`)
    continue
  }
  const items = timingItemsOf(text, alignment)
  if (!items) {
    mismatch++
    console.log(`  ! ${id} 对齐段数与切词对不上（${alignment.segments.length} 段），跳过`)
    continue
  }

  if (!apply) {
    written++
    console.log(`  · ${id} 可从缓存恢复（${items.length} 词 / ${accent}）`)
    continue
  }
  try {
    const res = await fetch(base + '/api/admin/articles/' + id + '/timing', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ items }),
    })
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || !body.ok) throw new Error('HTTP ' + res.status + ' ' + (body.error ?? ''))
    written++
    console.log(`  ✓ ${id} 写入 ${items.length} 词（${accent}）`)
  } catch (err) {
    console.log(`  ✗ ${id} 写入失败：${(err as Error).message}`)
  }
}

console.log(
  `[timing] 完成：${apply ? '写入' : '可写'} ${written} / 已有 ${skipped} / 无缓存 ${noCache} / 跳过 ${mismatch}` +
    (apply ? '' : '（未写入，加 --apply 才写）'),
)
