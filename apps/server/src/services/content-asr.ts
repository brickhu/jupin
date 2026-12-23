import { pcmToWav, transcriptMatchOf, wordMismatchContent } from '@jushuo/shared'
import type { InvalidCode } from '@jushuo/shared'
import { env } from '../env'

/**
 * ⭐ 内容门槛（2026-12-23 定）：只判断「有没有按原文正常读」，不评价发音好坏。
 *
 * 用千问 `qwen-audio-3.1-asr-flash` 转写，再做本地词级 WER 匹配。
 * 匹配通过 ⇒ 内容门槛通过（讯飞词级 / 音节报错早已不是门槛）；不匹配 ⇒ 整次当 READING_MISMATCH（弹窗标题“部分单词没读对”）。
 * 网络失败 / 没配 key / 模型没给转写 ⇒ unknown，调用方按原来的讯飞门槛兜底。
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

/**
 * 把内容判定套到原有讯飞 invalid 上（纯函数）：
 *   match    → 清空讯飞侧 invalid（有词级结果时）——「只要不是乱发音就给分」；
 *   mismatch → READING_MISMATCH（乱读 / 读错）；
 *   unknown  → 保留原判（ASR 挂了才回退到讯飞门槛）。
 */
export function invalidAfterContent(
  engineInvalid: InvalidCode | null,
  hasWords: boolean,
  verdict: ContentVerdict['verdict'],
): InvalidCode | null {
  if (verdict === 'match' && hasWords) return null
  if (verdict === 'mismatch') return 'READING_MISMATCH'
  return engineInvalid
}

/** 对整句 PCM 做一次 Qwen ASR，与原文做 WER 匹配。任何失败都退回 unknown（不拦人）。 */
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
      console.warn(`[content-asr] Qwen ASR HTTP ${res.status}，退回讯飞门槛`)
      return { verdict: 'unknown' }
    }
    const json = (await res.json()) as {
      output?: { text?: string }
      text?: string
      usage?: { input_tokens?: number; output_tokens?: number; duration?: number }
    }
    const transcript = String(json.output?.text ?? json.text ?? '').trim()
    if (!transcript) {
      console.warn('[content-asr] Qwen ASR 没有返回转写，退回讯飞门槛')
      return { verdict: 'unknown' }
    }
    const m = transcriptMatchOf(args.refText, transcript)
    console.log(
      `[content-asr] ${m.matched ? 'match' : 'mismatch'} wer=${m.wer.toFixed(3)}` +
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
    console.warn('[content-asr] Qwen ASR 调用失败，退回讯飞门槛：' + (err as Error).message)
    return { verdict: 'unknown' }
  }
}
