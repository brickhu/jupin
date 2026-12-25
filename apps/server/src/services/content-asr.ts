import { pcmToWav, transcriptMatchOf, wordMismatchContent } from '@jushuo/shared'
import { env } from '../env'
import { languageGateOf, nonEnglishDetail } from './content-language'

/**
 * ⭐ 内容门槛（2026-12-25 定）：只判断「有没有按原文正常读」，不评价发音好坏。
 *
 * 用千问 `qwen-audio-3.1-asr-flash` 转写：
 * · **硬门槛先做**：中文 / 日文假名 / 韩文 / 俄文等非拉丁文字，以及拉丁字母但语言识别为非英文
 *   （法 / 西 / 德等）⇒ 直接 mismatch，不调讯飞；
 * · 再做归一化（小写、缩略词展开、标点 / 连字符忽略、数词与数字 / 年份 / 百分比 / 小数等价）
 *   与**词级 Levenshtein 相似度**：`1 - 编辑距离 / max(原文比较词数, 转写比较词数)`；
 *   **相似度严格 > 0.79 才 match**；多读 / 漏读 / 换词 / 重复均按编辑次数计入；无固定错词数上限；
 * · repetitions / wrongWords 只留作日志观察，不改变相似度门槛。
 * 这是**调用讯飞评分之前的第一道门槛**：
 *   match（相似度 > 0.79 且无非英文）    ⇒ 才继续调讯飞评分；
 *   mismatch（≤ 0.79 或非英文内容）     ⇒ 调用方抛 `ReadingMismatchError`，**直接拒绝、不调讯飞**；
 *   unknown  ⇒ ASR 故障/没 key/没转写 ⇒ 按网络失败处理：不调讯飞、不扣能量、让用户重试。
 */
export const CONTENT_ASR_MODEL = 'qwen-audio-3.1-asr-flash'
const ENDPOINT = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'

export interface ContentVerdict {
  verdict: 'match' | 'mismatch' | 'unknown'
  transcript?: string
  similarity?: number
  wer?: number
  /** 原文已有的词被多读出来的次数（重复词；只记录观察，相似度仍按编辑距离计入多读） */
  repetitions?: number
  /** mismatch 时给用户看的具体原因 / 错词内容（如 `the 你发成了de`） */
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


/** 对整句 PCM 做一次 Qwen ASR：硬语言门槛 → 归一化 → 词级相似度 >0.79 通过；ASR 任何失败统一返回 unknown。 */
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
    /** 硬门槛：中文 / 非拉丁文字 / 非英文语言在归一化相似度之前直接拒绝 */
    const languageReject = languageGateOf(transcript, args.refText)
    if (languageReject) {
      console.log('[content-asr] mismatch language=' + languageReject.detail)
      return { verdict: 'mismatch', transcript, detail: languageReject.detail }
    }
    const m = transcriptMatchOf(args.refText, transcript)
    console.log(
      `[content-asr] ${m.matched ? 'match' : 'mismatch'} sim=${m.similarity.toFixed(4)} (>0.79)` +
        ` wer=${m.wer.toFixed(3)} wrong=${m.wrongWords.length}` +
        ` reps=${m.repetitions.length}` +
        (m.nonEnglish ? ` nonEnglish=${m.nonEnglish}` : '') +
        ` tokens=${m.referenceTokens.length}/${m.transcriptTokens.length}` +
        (json.usage ? ` in=${json.usage.input_tokens ?? '?'} out=${json.usage.output_tokens ?? '?'}` : ''),
    )
    return {
      verdict: m.matched ? 'match' : 'mismatch',
      transcript,
      similarity: m.similarity,
      wer: m.wer,
      repetitions: m.repetitions.length,
      ...(m.matched
        ? {}
        : { detail: m.nonEnglish ? nonEnglishDetail(m.nonEnglish) : wordMismatchContent(args.refText, transcript) }),
    }
  } catch (err) {
    console.warn('[content-asr] Qwen ASR 调用失败，按网络失败返回，不调讯飞：' + (err as Error).message)
    return { verdict: 'unknown' }
  }
}
