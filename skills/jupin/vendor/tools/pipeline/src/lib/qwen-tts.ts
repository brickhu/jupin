/**
 * Qwen-Audio-3.1-TTS-Flash：标准音 + **词级时间戳** + **表达指令**。
 *
 * 端点是 DashScope 的 **HTTP SSE** 接口（`POST /api/v1/services/audio/tts/SpeechSynthesizer`
 * + `X-DashScope-SSE: enable`）：一次请求回来两类事件 ——
 * `sentence-synthesis`（音频 base64 分片，按到达顺序拼）与 `sentence-end`（整句的 `words[]`）。
 *
 * ⚠️⚠️ **为什么是 HTTP 而不是 WebSocket**（2026-12-11 实测，同模型 / 音色 / 文本 / seed）：
 *   · 行内标签 `[empathetic]` 在 **HTTP 上真的生效**（F0 167→186 Hz、时长 +0.9s），
 *     在 **WS 上完全无效**（F0 172→171；WS 只对 `[very slowly]` 这类时长标签有反应）；
 *   · `instruction` 在 HTTP 上同样生效（F0→193 Hz），**且时间戳是真实的**；
 *   · ⇒ 表达只能走 `instruction`，而 `instruction` 的完整能力在 HTTP 上（WS 是阉割版）。
 *
 * ⚠️ **行内标签禁用**：`[empathetic]` 一出现，`words[]` 就退化成**等分**
 *    （HTTP 实测每词 374ms 一刀切；WS 实测 253–340ms）⇒ 逐词高亮会整句错位。
 *    正文里出现 `[...]` / `【...】` 直接抛错（合成入口处校验）。
 *
 * ⚠️⚠️ 下面这些是把真实返回 dump 下来看到的（改之前重新 dump）：
 *   ① **HTTP 的标点和 WS 挂的位置相反**：HTTP 挂在**下一个**词上
 *      （`"sleep"` + `". He"`；WS 是 `"sleep."` + `"He"`），逗号同理 `", so"`。
 *      ⇒ 不用自己剥标点：`alignToWords` 的 normalizeToken 本来就会剥前导标点再比对，
 *        但**时间跨度**是整段（含前导停顿）—— 逐词高亮最多早 ~100ms，可接受。
 *   ② **连字符仍会被拆开**（`well-known` → `well` + `-known`），与 WS / fish 一致，
 *      `alignToWords` 的「本地一个词吃掉 1…N 段」逻辑原样可用。
 *   ③ 音频分片是 `output.audio.data` 的 base64；24000Hz 单声道 mp3，
 *      与现有内容同参数，不用再转码。
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { plainWordsOf } from '@jushuo/shared'

import { JUPIN_DIR } from '../../../env.mjs'
import { alignToWords, type Alignment, type AlignmentSegment } from './fishaudio'

/** 默认音色 —— **产品决定**，与 fish 的 DEFAULT_VOICE_ID 同理：写死在代码里，可评审、可回滚。 */
export const DEFAULT_VOICE_US = 'Donna_v3.1'
export const DEFAULT_VOICE_UK = 'Eric_v3.1'

const DEFAULT_URL = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer'
const DEFAULT_MODEL = 'qwen-audio-3.1-tts-flash'
const TIMEOUT_MS = 120_000
/** 缓存跟着生产资料根目录走（工作区 .jupin/cache/qwen），不写全局 skill 目录 */
const CACHE_DIR = resolve(JUPIN_DIR, 'cache/qwen')

export interface QwenSynthesis {
  audio: Buffer
  alignment: Alignment
  text: string
  voice: string
  /** 本次用的表达指令（null = 中性朗读） */
  instruction: string | null
  /** 本次用的语速倍率（默认 1.0） */
  rate: number
  /** 「这份音频是怎么来的」指纹 —— 落进 content/audio/manifest.json */
  fingerprint: string
  cached: boolean
}

interface QwenEnv {
  key: string
  url: string
  model: string
}

function readEnv(): QwenEnv {
  const key = process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY
  if (!key) {
    throw new Error(
      '缺少 QWEN_API_KEY / DASHSCOPE_API_KEY —— 写进 .env.local（本机）或 .env.dev / .env.prod 后重试',
    )
  }
  return {
    key,
    url: process.env.QWEN_TTS_URL || DEFAULT_URL,
    model: modelOf(),
  }
}

/** 模型名（**不读凭据**：只读盘上缓存时也要能算缓存键，见 readCachedAlignment） */
function modelOf(): string {
  return process.env.QWEN_TTS_MODEL || DEFAULT_MODEL
}

/**
 * 音色 → 口音。
 * ⚠️ 口音**由音色决定**，指令里不许写（shared/instruction.ts 会拦）——
 *    否则同一句的英音版和美音版会互相打架（prd §8.2）。
 */
export function voiceOfAccent(accent: 'us' | 'uk'): string {
  return accent === 'uk'
    ? process.env.QWEN_VOICE_UK || DEFAULT_VOICE_UK
    : process.env.QWEN_VOICE_US || DEFAULT_VOICE_US
}

export function fingerprintOf(
  text: string,
  voice: string,
  instruction: string | null,
  model: string,
  rate = 1,
): string {
  const h = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12)
  /** 默认 rate=1 不带标记：既有 manifest 指纹不变 */
  const rateTag = rate === 1 ? '' : ':rate=' + rate
  return `qwen-http:${model}:${voice}${instruction ? ':' + h(instruction) : ''}${rateTag}:${h(text)}`
}

function cacheKeyOf(text: string, voice: string, instruction: string | null, model: string, rate = 1): string {
  /** 默认 rate=1 与旧 cache key 完全一致；非默认才加后缀，避免旧缓存全部失效 */
  const ratePart = rate === 1 ? '' : '\nrate=' + rate
  return createHash('sha1').update(`http2\n${model}\n${voice}\n${instruction ?? ''}\n${text}${ratePart}`).digest('hex')
}

/**
 * ⭐ **只读磁盘缓存的对齐数据**（**绝不合成、不花钱**）。
 *
 * 用途：已经生成过、但当时没把时间戳入库的句子 —— 对齐数据只在合成那一刻有，
 * 之后唯一的来源就是这份缓存。命中就说明"这条音频就是由这次合成产出的"
 * （`produceStandardAudio` 走缓存时写的就是它），时间戳与线上音频同源。
 *
 * @returns 命中的对齐；没有缓存就是 null（**不要**为了拿它去调引擎，那是计费动作）
 */
export function readCachedAlignment(
  text: string,
  opts: { voice: string; instruction?: string | null; rate?: number },
): Alignment | null {
  const instruction = (opts.instruction ?? '').trim() || null
  const key = cacheKeyOf(text, opts.voice, instruction, modelOf(), opts.rate ?? 1)
  const alignPath = resolve(CACHE_DIR, `${key}.json`)
  if (!existsSync(alignPath)) return null
  try {
    return JSON.parse(readFileSync(alignPath, 'utf8')) as Alignment
  } catch {
    return null
  }
}

interface WordTs {
  text: string
  begin_time: number
  end_time: number
}

/** 一条 SSE 事件块解析出来的东西 */
export interface QwenSseEvent {
  /** 音频分片（base64），按到达顺序拼接 */
  audio?: string
  /** `sentence-end` 的整句时间戳 */
  words?: WordTs[]
  /** 引擎在流里报的错（HTTP 200 也可能是错） */
  error?: string
}

/**
 * SSE 事件块 → 音频分片 / 词时间戳 / 错误。
 * 纯函数（只做 JSON 解析），便于单测 —— 形状抄的是真实返回，见文件头。
 */
export function parseSseEvent(block: string): QwenSseEvent | null {
  const data = block
    .split(/\r?\n/)
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .join('\n')
  if (data === '' || data === '[DONE]') return null

  let evt: {
    code?: string
    message?: string
    output?: {
      type?: string
      audio?: { data?: string }
      sentence?: { words?: WordTs[] }
    }
  }
  try {
    evt = JSON.parse(data) as typeof evt
  } catch {
    return null // 心跳 / 非 JSON 行：跳过，别让它毁掉整次合成
  }
  if (evt.code) return { error: `${evt.code} ${evt.message ?? ''}` }
  const out = evt.output
  if (!out) return null
  return {
    audio: out.audio?.data,
    words: out.type === 'sentence-end' ? out.sentence?.words : undefined,
  }
}

/**
 * 等分守卫 —— 引擎对**部分文本**会把 `words[]` 退化成等分（每词同一时长）。
 * 这种时间戳进库 = 逐词高亮整句错位，而且**条数是对的**（对不齐的校验拦不住），
 * 所以必须单独拦一次。
 *
 * ⚠️ 已实测的触发例：以 `Don't` / `Can't` / `Won't` 开头的句子
 *    （`Don't go.` → 480/480；`Can't you see?` → 427/426/427），
 *    而以 `It's` / `Isn't` 开头、或从句中出现的缩写都正常 —— 疑似引擎展开缩写时对齐失配。
 */
export function isEqualTiming(segments: AlignmentSegment[]): boolean {
  if (segments.length < 4) return false
  const durs = segments.map((s) => s.end - s.start)
  const mean = durs.reduce((a, b) => a + b, 0) / durs.length
  const sd = Math.sqrt(durs.reduce((a, b) => a + (b - mean) ** 2, 0) / durs.length)
  return mean > 0 && sd / mean < 0.05
}

export function assertRealTiming(segments: AlignmentSegment[]): void {
  if (segments.length < 4) return
  const durs = segments.map((s) => s.end - s.start)
  const mean = durs.reduce((a, b) => a + b, 0) / durs.length
  const sd = Math.sqrt(durs.reduce((a, b) => a + (b - mean) ** 2, 0) / durs.length)
  if (mean > 0 && sd / mean < 0.05) {
    throw new Error(
      `引擎返回了等分时间戳（${segments.length} 个词都约 ${Math.round(mean * 1000)}ms）—— 这句不能用；` +
        '已知触发例：以 Don\'t / Can\'t / Won\'t 开头的句子，见 qwen-tts.ts 文件头',
    )
  }
}

/** 一次合成任务（只有这一处碰网） */
function requestOnce(
  env: QwenEnv,
  text: string,
  voice: string,
  instruction: string | null,
  rate = 1,
): Promise<{ audio: Buffer; words: WordTs[] }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  return (async () => {
    try {
      const res = await fetch(env.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.key}`,
          'Content-Type': 'application/json',
          'X-DashScope-SSE': 'enable',
        },
        body: JSON.stringify({
          model: env.model,
          input: {
            text,
            voice,
            format: 'mp3',
            sample_rate: 24000,
            word_timestamp_enabled: true,
            ...(rate === 1 ? {} : { rate }),
            ...(instruction ? { instruction } : {}),
          },
        }),
        signal: controller.signal,
      })
      if (!res.ok) {
        throw new Error(`qwen-tts HTTP ${res.status}：${(await res.text()).slice(0, 300)}`)
      }
      if (!res.body) throw new Error('qwen-tts 没有响应体')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      const chunks: Buffer[] = []
      const words: WordTs[] = []
      let failure: string | null = null
      let buf = ''

      const handle = (block: string) => {
        const evt = parseSseEvent(block)
        if (!evt) return
        if (evt.error) {
          failure = evt.error
          return
        }
        if (evt.audio) chunks.push(Buffer.from(evt.audio, 'base64'))
        if (evt.words?.length) words.push(...evt.words)
      }

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        let at = buf.indexOf('\n\n')
        while (at !== -1) {
          handle(buf.slice(0, at))
          buf = buf.slice(at + 2)
          at = buf.indexOf('\n\n')
        }
      }
      if (buf.trim()) handle(buf)
      if (failure) throw new Error(`qwen-tts 失败：${failure}`)
      return { audio: Buffer.concat(chunks), words }
    } finally {
      clearTimeout(timer)
    }
  })()
}

/**
 * 合成一句。
 *
 * @param text  要朗读的英文（**正文原样**，不含任何标签 —— 见文件头「行内标签禁用」）
 * @param opts.voice - 音色（口音由它决定）
 * @param opts.instruction - 表达指令（null = 中性）
 * @param opts.rate - 语速倍率（0.5–2.0，默认 1.0）
 * @param opts.cache - 默认 true
 */
export async function synthesizeQwen(
  text: string,
  opts: { voice: string; instruction?: string | null; rate?: number; cache?: boolean; allowEqualTiming?: boolean },
): Promise<QwenSynthesis> {
  const env = readEnv()
  const instruction = (opts.instruction ?? '').trim() || null
  const voice = opts.voice
  const rate = opts.rate ?? 1
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) throw new Error('qwen rate 必须在 [0.5, 2.0] 内')
  /**
   * ⚠️ 行内标签是**明令禁止**的（会把时间戳降级成等分，见文件头「行内标签禁用」）：
   *    正文里出现 `[...]` / `【...】` 就直接炸，别让它悄悄进到引擎里。
   */
  if (/\[[^\]]*\]|【[^】]*】/.test(text)) {
    throw new Error(
      `正文里不能有行内标签（${text.slice(0, 40)}…）—— 表达只能走 instruction`,
    )
  }

  const key = cacheKeyOf(text, voice, instruction, env.model, rate)
  const fingerprint = fingerprintOf(text, voice, instruction, env.model, rate)
  const audioPath = resolve(CACHE_DIR, `${key}.mp3`)
  const alignPath = resolve(CACHE_DIR, `${key}.json`)

  if ((opts.cache ?? true) && existsSync(audioPath) && existsSync(alignPath)) {
    return {
      audio: await readFile(audioPath),
      alignment: (() => {
        const a = JSON.parse(readFileSync(alignPath, 'utf8')) as Alignment
        if (!opts.allowEqualTiming) assertRealTiming(a.segments)
        return a
      })(),
      text,
      voice,
      instruction,
      rate,
      fingerprint,
      cached: true,
    }
  }

  const { audio, words } = await requestOnce(env, text, voice, instruction, rate)
  if (audio.byteLength === 0) throw new Error('qwen-tts 没有返回音频')

  // ⚠️ 见文件头 ①／②：毫秒转秒后交给**同一条**对齐断言（标点由 alignToWords 自己剥）
  const segments = words.map((w) => ({
    text: w.text.trim(),
    start: w.begin_time / 1000,
    end: w.end_time / 1000,
  }))
  const alignedSegments = alignToWords(text, segments)
  if (!opts.allowEqualTiming) assertRealTiming(alignedSegments)
  const aligned: Alignment = {
    segments: alignedSegments,
    audioDuration: segments.length ? segments[segments.length - 1]!.end : 0,
  }

  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(audioPath, audio)
  await writeFile(alignPath, JSON.stringify(aligned, null, 2))

  return { audio, alignment: aligned, text, voice, instruction, rate, fingerprint, cached: false }
}

/** 词数（日志用）—— 与对齐口径同一处实现 */
export function wordCountOf(text: string): number {
  return plainWordsOf(text).length
}
