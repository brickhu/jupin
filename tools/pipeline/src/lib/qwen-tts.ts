/**
 * Qwen-Audio-3.1-TTS-Flash：标准音 + **词级时间戳** + **表达指令**。
 *
 * 端点是 DashScope 的 WebSocket 流式接口（`/api-ws/v1/inference`），一次任务：
 * run-task（配参）→ task-started → continue-task（送文本）→ 音频帧 + result-generated
 * （每句一条 `sentence`，带 `words[]`）→ finish-task → task-finished。
 *
 * ⚠️⚠️ 下面这些**不是文档写的，是把真实返回 dump 下来看到的**（同 fishaudio 的规矩：改之前重新 dump）：
 *
 *   ① **按标点切句**：一句话里有逗号/句号就会被切成多个 `sentence`，**每句各回一份 `words`**。
 *      只取最后一个 `sentence` ⇒ 前半句没有时间戳（实测 8 个词只剩 4 个）。
 *      ⇒ 必须按句子顺序把 `words` 拼起来（时间轴是**全局累积**的，不用再加偏移）。
 *
 *   ② **连字符会被拆开**：`well-known` → `well` + `-known`，
 *      `subsistence-oriented` → `subsistence` + `-oriented`（后一段带前导 `-`）。
 *      与 fish 的拆法一致，所以 `alignToWords` 那段"本地一个词吃掉 1…N 段"的逻辑原样可用。
 *
 *   ③ **行内标签（`[excited]`）会毁掉时间戳**：实测加了标签之后 `words[]` 变成**等分**
 *      （每段 253–271ms 一刀切，标签自己还占一段）。⇒ **不用行内标签**，
 *      表达一律走 `instruction` 参数（它的时间戳是真实的）。见 prd §8.1。
 *
 *   ④ 音频帧**不一定**带 binary 标记：可能以文本帧下发（内容以 `ID3` 开头）。
 *      ⇒ 判据用「首字节是不是 `{`」，别用 isBinary。
 *
 *   ⑤ 请求 24000Hz 就返回 24000Hz 单声道 mp3 —— 和我们现有内容一致，不用再转码。
 */

import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { plainWordsOf } from '@jushuo/shared'

import { ROOT } from '../../../env.mjs'
import { alignToWords, type Alignment } from './fishaudio'

/** 默认音色 —— **产品决定**，与 fish 的 DEFAULT_VOICE_ID 同理：写死在代码里，可评审、可回滚。 */
export const DEFAULT_VOICE_US = 'Betty_v3.1'
export const DEFAULT_VOICE_UK = 'Eric_v3.1'

const DEFAULT_URL = 'wss://dashscope.aliyuncs.com/api-ws/v1/inference'
const DEFAULT_MODEL = 'qwen-audio-3.1-tts-flash'
const TIMEOUT_MS = 120_000
const CACHE_DIR = resolve(ROOT, 'tools/pipeline/data/cache/qwen')

export interface QwenSynthesis {
  audio: Buffer
  alignment: Alignment
  text: string
  voice: string
  /** 本次用的表达指令（null = 中性朗读） */
  instruction: string | null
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
): string {
  const h = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12)
  return `qwen:${model}:${voice}${instruction ? ':' + h(instruction) : ''}:${h(text)}`
}

function cacheKeyOf(text: string, voice: string, instruction: string | null, model: string): string {
  return createHash('sha1').update(`${model}\n${voice}\n${instruction ?? ''}\n${text}`).digest('hex')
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
  opts: { voice: string; instruction?: string | null },
): Alignment | null {
  const instruction = (opts.instruction ?? '').trim() || null
  const key = cacheKeyOf(text, opts.voice, instruction, modelOf())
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

interface Sentence {
  index: number
  words: WordTs[]
}

/** 一次合成任务（只有这一处碰网） */
function requestOnce(
  env: QwenEnv,
  text: string,
  voice: string,
  instruction: string | null,
): Promise<{ audio: Buffer; sentences: Sentence[] }> {
  return new Promise((res, rej) => {
    const taskId = randomUUID()
    const chunks: Buffer[] = []
    const sentences: Sentence[] = []
    let started = false
    /**
     * ⚠️ 用 **Node 自带的 WebSocket**（不是 `ws` 包）：
     *    这个仓库的 tools 依赖里没有 ws，而它又只为了一个 header 鉴权 ——
     *    Node 22 的 WebSocket 支持 `{ headers }`（实测能拿到 task-started），
     *    少一个依赖、少一次「本地有、容器里没有」的踩坑。
     */
    const ws = new WebSocket(env.url, { headers: { Authorization: `Bearer ${env.key}` } } as never)
    ws.binaryType = 'arraybuffer'
    const timer = setTimeout(() => {
      ws.close()
      rej(new Error(`qwen-tts 超过 ${TIMEOUT_MS / 1000}s 没有返回`))
    }, TIMEOUT_MS)

    const send = (o: unknown) => ws.send(JSON.stringify(o))
    const done = (fn: () => void) => {
      clearTimeout(timer)
      try {
        ws.close()
      } catch {
        /* 已经关了 */
      }
      fn()
    }

    ws.onopen = () => {
      send({
        header: { action: 'run-task', task_id: taskId, streaming: 'duplex' },
        payload: {
          input: {},
          task_group: 'audio',
          task: 'tts',
          function: 'SpeechSynthesizer',
          model: env.model,
          parameters: {
            text_type: 'PlainText',
            voice,
            format: 'mp3',
            sample_rate: 24000,
            word_timestamp_enabled: true,
            ...(instruction ? { instruction } : {}),
          },
        },
      })
    }

    ws.onmessage = (ev: MessageEvent) => {
      const buf = Buffer.from(ev.data as ArrayBuffer)
      // ⚠️ 见文件头 ④：音频帧可能伪装成文本帧（判据是首字节，不是 binary 标记）
      if (buf.subarray(0, 1).toString() !== '{') {
        chunks.push(buf)
        return
      }
      const msg = JSON.parse(buf.toString('utf8')) as {
        header?: { event?: string; error_code?: string; error_message?: string }
        payload?: {
          output?: { type?: string; sentence?: { index: number; words?: WordTs[] } }
        }
      }
      const evt = msg.header?.event
      if (evt === 'task-started' && !started) {
        started = true
        send({
          header: { action: 'continue-task', task_id: taskId, streaming: 'duplex' },
          payload: { input: { text } },
        })
        send({
          header: { action: 'finish-task', task_id: taskId, streaming: 'duplex' },
          payload: { input: {} },
        })
        return
      }
      if (evt === 'result-generated') {
        // ⚠️ 见文件头 ①：必须按句子收集，不能只留最后一句
        const out = msg.payload?.output
        if (out?.type === 'sentence-end' && out.sentence?.words?.length) {
          sentences.push({ index: out.sentence.index, words: out.sentence.words })
        }
        return
      }
      if (evt === 'task-finished') {
        done(() => res({ audio: Buffer.concat(chunks), sentences }))
        return
      }
      if (evt === 'task-failed') {
        done(() =>
          rej(new Error(`qwen-tts 失败：${msg.header?.error_code} ${msg.header?.error_message ?? ''}`)),
        )
      }
    }

    ws.onerror = () => done(() => rej(new Error('qwen-tts 的连接出错了（多半是网络/鉴权）')))
  })
}

/**
 * 合成一句。
 *
 * @param text  要朗读的英文（**正文原样**，不含任何标签 —— 见文件头 ③）
 * @param opts.voice - 音色（口音由它决定）
 * @param opts.instruction - 表达指令（null = 中性）
 * @param opts.cache - 默认 true
 */
export async function synthesizeQwen(
  text: string,
  opts: { voice: string; instruction?: string | null; cache?: boolean },
): Promise<QwenSynthesis> {
  const env = readEnv()
  const instruction = (opts.instruction ?? '').trim() || null
  const voice = opts.voice
  /**
   * ⚠️ 行内标签是**明令禁止**的（会把时间戳降级成等分，见文件头 ③）：
   *    正文里出现 `[` 就直接炸，别让它悄悄进到引擎里。
   */
  if (/\[[^\]]*\]/.test(text)) {
    throw new Error(`正文里不能有行内标签（${text.slice(0, 40)}…）—— 表达只能走 instruction`)
  }

  const key = cacheKeyOf(text, voice, instruction, env.model)
  const fingerprint = fingerprintOf(text, voice, instruction, env.model)
  const audioPath = resolve(CACHE_DIR, `${key}.mp3`)
  const alignPath = resolve(CACHE_DIR, `${key}.json`)

  if ((opts.cache ?? true) && existsSync(audioPath) && existsSync(alignPath)) {
    return {
      audio: await readFile(audioPath),
      alignment: JSON.parse(await readFile(alignPath, 'utf8')) as Alignment,
      text,
      voice,
      instruction,
      fingerprint,
      cached: true,
    }
  }

  const { audio, sentences } = await requestOnce(env, text, voice, instruction)
  if (audio.byteLength === 0) throw new Error('qwen-tts 没有返回音频')

  // ⚠️ 见文件头 ①／②：按句子拼、毫秒转秒，然后交给**同一条**对齐断言
  const segments = sentences
    .flatMap((s) => s.words)
    .map((w) => ({ text: w.text.trim(), start: w.begin_time / 1000, end: w.end_time / 1000 }))
  const aligned: Alignment = {
    segments: alignToWords(text, segments),
    audioDuration: segments.length ? segments[segments.length - 1]!.end : 0,
  }

  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(audioPath, audio)
  await writeFile(alignPath, JSON.stringify(aligned, null, 2))

  return { audio, alignment: aligned, text, voice, instruction, fingerprint, cached: false }
}

/** 词数（日志用）—— 与对齐口径同一处实现 */
export function wordCountOf(text: string): number {
  return plainWordsOf(text).length
}
