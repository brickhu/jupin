import { pcmToWav, transcriptMatchOf, wordMismatchContent } from '@jushuo/shared'
import { env } from '../env'

/**
 * ⭐ 内容门槛（2026-12-23 定）：只判断「有没有按原文正常读」，不评价发音好坏。
 *
 * 用千问 `qwen-audio-3.1-asr-flash` 转写；归一化后做词级对齐，按**去重后的错词数**判定：
 * 允许错词数 = `min(10, floor(原文词数 × 15%))`（无下限：短句按比例不足 1 个即 0 容错；最多 10 个词；
 * 相同单词错多次只算 1 个）。
 * 这是**调用讯飞评分之前的第一道门槛**：
 *   match（错词数 ≤ 允许数）    ⇒ 才继续调讯飞评分；
 *   mismatch（错词数 > 允许数） ⇒ 调用方抛 `ReadingMismatchError`，**直接拒绝、不调讯飞**；
 *   unknown  ⇒ ASR 故障/没 key/没转写 ⇒ 按网络失败处理：不调讯飞、不扣能量、让用户重试。
 */
export const CONTENT_ASR_MODEL = 'qwen-audio-3.1-asr-flash'
const ENDPOINT = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'

export interface ContentVerdict {
  verdict: 'match' | 'mismatch' | 'unknown'
  transcript?: string
  wer?: number
  /** mismatch 时给用户看的具体错词内容（如 `the 你发成了de`） */
  detail?: string
}

export interface ContentDeps {
  fetchImpl?: typeof fetch
  apiKey?: string
  model?: string
  endpoint?: string
}

/** 内容门槛失败（READING_MISMATCH）：在调讯飞前直接抛，路由/异步链路按 invalid 处理。 */
export class ReadingMismatchError extends Error {
  readonly code = 'READING_MISMATCH' as const
  readonly detail: string
  constructor(detail?: string) {
    super(detail || '部分单词没读对')
    this.name = 'ReadingMismatchError'
    this.detail = detail || ''
  }
}

/** 对整句 PCM 做一次 Qwen ASR，按去重错词数判定（≤ min(10, floor(15%)) 通过）；ASR 任何失败统一返回 unknown。 */
export async function judgeReadingContent(args: {
  refText: string
  pcm: Uint8Array
  deps?: ContentDeps
}): Promise<ContentVerdict> {
  const key = args.deps?.apiKey ?? env.DASHSCOPE_API_KEY
  if (!key) return { verdict: 'unknown' }
  try {
    const wav = pcmToWav(args.pcm, 16000, 1, 16)
    const data = 'data:audio/wav;base64,' + Buffer.from(wav).toString('base64')
    const model = args.deps?.model ?? CONTENT_ASR_MODEL
    const endpoint = args.deps?.endpoint ?? ENDPOINT
    const body = {
      model,
      input: {
        messages: [
          { role: 'user', content: [{ type: 'input_audio', input_audio: { data } }] },
        ],
      },
      parameters: { sample_rate: '16000', format: 'wav' },
    }
    const res = await (args.deps?.fetchImpl ?? fetch)(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'X-DashScope-SSE': 'disable',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      console.warn(`[content-asr] Qwen ASR HTTP ${res.status}，按网络失败返回，不调讯飞`)
      return { verdict: 'unknown' }
    }
    const json = (await res.json()) as {
      output?: { text?: string }
      text?: string
      usage?: { input_tokens?: number; output_tokens?: number; duration?: number }
    }
    const transcript = String(json.output?.text ?? json.text ?? '').trim()
    if (!transcript) {
      console.warn('[content-asr] Qwen ASR 没有返回转写，按网络失败返回，不调讯飞')
      return { verdict: 'unknown' }
    }
    const m = transcriptMatchOf(args.refText, transcript)
    console.log(
      `[content-asr] ${m.matched ? 'match' : 'mismatch'} wer=${m.wer.toFixed(3)}` +
        ` wrong=${m.wrongWords.length}/${m.allowedErrors}` +
        ` tokens=${m.referenceTokens.length}/${m.transcriptTokens.length}` +
        (json.usage ? ` in=${json.usage.input_tokens ?? '?'} out=${json.usage.output_tokens ?? '?'}` : ''),
    )
    return {
      verdict: m.matched ? 'match' : 'mismatch',
      transcript,
      wer: m.wer,
      ...(m.matched ? {} : { detail: wordMismatchContent(args.refText, transcript) }),
    }
  } catch (err) {
    console.warn('[content-asr] Qwen ASR 调用失败，按网络失败返回，不调讯飞：' + (err as Error).message)
    return { verdict: 'unknown' }
  }
}
