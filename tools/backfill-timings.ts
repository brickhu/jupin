#!/usr/bin/env node
/**
 * ⭐ **回填逐词时间戳**（`articles.audios[].timing.items`）—— **不重新合成、不花钱**。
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
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { plainWordsOf } from '../packages/shared/src/tokenize'
import type { Alignment, AlignmentSegment } from './pipeline/src/lib/fishaudio'
import { readCachedAlignment, voiceOfAccent } from './pipeline/src/lib/qwen-tts'
import { DEFAULT_VOICE_BY_LANG } from '../packages/shared/src/voices'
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

/** 缓存目录（两代引擎各一份；对齐数据在两处都可能） */
const CACHE_ROOT = resolve(import.meta.dirname, 'pipeline/data/cache')

/**
 * 一个词/一段文本的比较形：只留字母数字，小写。
 * ⚠️ 两端用**同一个**归一化（缓存里的段文本 ↔ `plainWordsOf(text)`），
 *    否则 `you're` / 连字符的写法差异会让本来同源的句子匹配不上。
 */
function normWord(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9']/g, '')
}

/**
 * 缓存里的对齐按「整句的词序列」建索引 —— **不靠缓存键匹配**。
 *
 * ⚠️ 为什么不能只靠缓存键：键里带模型 / 音色 / 指令，而那些句子的合成参数
 *    （音色、`lead`、模型）后来变过 —— 键对不上，但**音频与对齐是同一条**。
 *    实测 dev 那 15 条就是这种情况：键 0 命中、按词序列 100% 命中。
 */
function indexAlignments(): Map<string, Alignment[]> {
  const index = new Map<string, Alignment[]>()
  for (const engine of ['fishaudio', 'qwen']) {
    let files: string[] = []
    try {
      files = readdirSync(resolve(CACHE_ROOT, engine)).filter((f) => f.endsWith('.json'))
    } catch {
      continue
    }
    for (const f of files) {
      let al: Alignment
      try {
        al = JSON.parse(readFileSync(resolve(CACHE_ROOT, engine, f), 'utf8')) as Alignment
      } catch {
        continue
      }
      const segs = Array.isArray(al?.segments) ? al.segments : []
      if (segs.length === 0) continue
      const key = segs.map((seg) => normWord(seg.text)).join(' ')
      const list = index.get(key) ?? []
      list.push(al)
      index.set(key, list)
    }
  }
  return index
}

/** 这一句的词序列（与缓存索引同一套归一化） */
function wordsKeyOf(text: string): string {
  return plainWordsOf(text).map(normWord).join(' ')
}

/** 逐词"在说话"的 0/1 序列（按包络的帧长切） */
function activityOf(segments: AlignmentSegment[], frames: number, frameMs: number): number[] {
  const act = new Array<number>(frames).fill(0)
  for (const seg of segments) {
    const from = Math.max(0, Math.floor((seg.start * 1000) / frameMs))
    const to = Math.min(frames - 1, Math.floor((seg.end * 1000) / frameMs))
    for (let i = from; i <= to; i++) act[i] = 1
  }
  return act
}

/**
 * ⭐ **用包络验一下这份对齐是不是这条音频**的（相关系数 0..1）。
 *
 * ⚠️ 这是"文本匹配"那一步的**判据**：同一段文本的另一次合成也可能留在缓存里，
 *    而它的停顿位置会不同 —— 与线上音频的响度包络就相关不上。
 *    （实测同源的 15 句在 lag 0 上 0.31–0.68；不同 take 会明显更低或错位。）
 */
function correlationWithEnvelope(segments: AlignmentSegment[], levels: number[], frameMs: number): number {
  if (levels.length < 3 || frameMs <= 0) return 0
  const act = activityOf(segments, levels.length, frameMs)
  return pearson(levels, act)
}

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  if (n < 3) return 0
  let ma = 0
  let mb = 0
  for (let i = 0; i < n; i++) {
    ma += a[i] as number
    mb += b[i] as number
  }
  ma /= n
  mb /= n
  let va = 0
  let vb = 0
  let cov = 0
  for (let i = 0; i < n; i++) {
    const da = (a[i] as number) - ma
    const db = (b[i] as number) - mb
    va += da * da
    vb += db * db
    cov += da * db
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0
}
interface Detail {
  audio: {
    full: string
    durationMs: number | null
    timing: { items?: unknown[]; levels?: number[]; frameMs?: number } | null
  } | null
}

/** 缓存那次合成时长与库里音频时长的容忍差：引擎报的时长不含 mp3 帧填充（实测稳定差 ~110–140ms） */
const DURATION_TOLERANCE_MS = 250
/** 与响度包络的最小相关系数（同源实测 0.31–0.68；另一个 take 会明显更低） */
const MIN_CORRELATION = 0.2

async function getJson<T>(path: string, auth = false): Promise<T> {
  const res = await fetch(base + path, { headers: auth ? { Authorization: 'Bearer ' + token } : {} })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  const body = (await res.json()) as { data?: T }
  return body.data as T
}

const list = (await getJson<{ items: Card[] }>('/api/articles?limit=100')).items ?? []
/** 缓存里的对齐（两代引擎都扫；按词序列建索引，见 indexAlignments 的说明） */
const index = indexAlignments()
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
  /** accent（播放哪条音频）→ TTS 音色 id（服务端按它写 audios 里对应的那条） */
  const voice = accent === 'uk' ? 'Eric_v3.1' : DEFAULT_VOICE_BY_LANG.en

  /**
   * ⚠️ 判据是**条数对不对**，不是"有没有 items" —— 有条数不对的（引擎给过零长度段，
   *    旧过滤把它丢了 ⇒ 15 词的句子只剩 14 条），那种必须**重写**，否则客户端仍退回等分。
   */
  const expected = plainWordsOf(text).length
  const have = Array.isArray(audio.timing?.items) ? audio.timing!.items!.length : 0
  if (expected > 0 && have === expected) {
    skipped++
    continue
  }

  const storedMs = Number(audio.durationMs) || 0
  const levels = Array.isArray(audio.timing?.levels) ? audio.timing!.levels! : []
  const frameMs = Number(audio.timing?.frameMs) || 100

  /**
   * ① 先按缓存键精确找（同一组模型 / 音色 / 指令 —— 最硬的证据）；
   * ② 键没命中再从**词序列索引**里找：合成参数后来变过、但音频与对齐是同一条
   *    （dev 那 15 条就是这种：键 0 命中、词序列 100% 命中）。
   *    ⚠️ 第二步带两道判据 —— 段数必须等于 `plainWordsOf`、且要与**响度包络**相关得上。
   */
  let alignment = readCachedAlignment(text, { voice: voiceOfAccent(accent), instruction: row.instruction ?? null })
  let source: 'key' | 'text' = 'key'
  if (!alignment) {
    const wordsKey = wordsKeyOf(text)
    const wordCount = plainWordsOf(text).length
    const scored = (index.get(wordsKey) ?? [])
      .filter((al) => al.segments.length === wordCount)
      .filter((al) => storedMs <= 0 || Math.abs(Math.round(al.audioDuration * 1000) - storedMs) <= DURATION_TOLERANCE_MS)
      .map((al) => ({ al, corr: correlationWithEnvelope(al.segments, levels, frameMs) }))
      .sort((x, y) => y.corr - x.corr)
    const best = scored[0]
    /** 有包络就必须相关得上：宁可不上报，也不能拿"另一次合成"的对齐去指错词 */
    if (best && (levels.length === 0 || best.corr >= MIN_CORRELATION)) {
      alignment = best.al
      source = 'text'
    }
  }
  if (!alignment) {
    noCache++
    console.log(`  - ${id} 缓存里没有可用的对齐（只能重新合成，按量计费）`)
    continue
  }
  const cachedMs = Math.round(alignment.audioDuration * 1000)
  if (storedMs > 0 && Math.abs(cachedMs - storedMs) > DURATION_TOLERANCE_MS) {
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
    console.log(`  · ${id} 可从缓存恢复（${items.length} 词 / ${accent} / ${source === 'key' ? '按缓存键' : '按词序列'}）`)
    continue
  }
  try {
    const res = await fetch(base + '/api/admin/articles/' + id + '/timing', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ voice, items }),
    })
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || !body.ok) throw new Error('HTTP ' + res.status + ' ' + (body.error ?? ''))
    written++
    console.log(`  ✓ ${id} 写入 ${items.length} 词（${accent} / ${source === 'key' ? '按缓存键' : '按词序列'}）`)
  } catch (err) {
    console.log(`  ✗ ${id} 写入失败：${(err as Error).message}`)
  }
}

console.log(
  `[timing] 完成：${apply ? '写入' : '可写'} ${written} / 已有 ${skipped} / 无缓存 ${noCache} / 跳过 ${mismatch}` +
    (apply ? '' : '（未写入，加 --apply 才写）'),
)
