import { pcmToWav } from '@jushuo/shared'
import { env } from '../env'
import { judgeReadingContent, type ContentDeps, type ContentVerdict } from './content-asr'

/**
 * ⭐ 内容门槛主判定（2026-12-24 定）：火山方舟 System One，只用**一个 yes/no 二选一**。
 *
 * 给它「原文 + 整段录音 + 一个问题」：
 *   “这段话有没有把原文完整、正确地读出来？”
 * yes 必须同时满足：没有读错/乱读、没有漏词、没有加入原文没有的词或句子、每个词和整句都听得清；
 * 出现任一项就 no。**结巴式重复同一个词不算多读、不因此判否**（用户 2026-12-24 选 A）；
 * 正常口音、连读、弱读、语速不影响。
 *
 * ⚠️ 不给数字/年份/百分比写特例：System One 直接听音频对比语义，2026 读 twenty twenty-six /
 *    two thousand twenty-six、10% 读 ten percent 都自然算对；加说明反而干扰（实测）。
 * ⚠️ 提示词用英文：中文版实测把 two thousand twenty-six 误判为 no；英文版 16k WAV 两轮 8 条全对。
 * ⚠️ 只信 `choice`（yes/no）；概率与 usage 只记日志，不参与门槛。
 * ⚠️ 没 key / HTTP 失败 / 超时 / 没有合法 choice ⇒ unknown，**自动降级**到 Qwen ASR 文本门槛
 *    （content-asr.ts，保留其归一化与容错规则）；两边都 unknown 才按网络失败返回 500。
 */
export const SYSTEM_ONE_GATE_MODEL = 'doubao-seed-2-1-lite-260915'
export const SYSTEM_ONE_GATE_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v1/systemone'
const SYSTEM_ONE_GATE_TIMEOUT_MS = 15_000

/** System One 判 no 时的通用说明（它只答 yes/no，不列具体错词） */
export const CONTENT_GATE_MISMATCH_DETAIL =
  '这次朗读没有通过原文核对，可能有读错、漏词、多读原文外的词或听不清，请对照原文重读'

/** 英文提示词 + 二选一标准（A：结巴式重复同一个词不算多读，不判否） */
export function systemOneGatePrompt(refText: string): string {
  return [
    `Reference sentence: ${String(refText ?? '').trim()}`,
    '',
    'Listen to the recording. Does the speaker read the reference sentence completely and correctly?',
    '',
    'Answer "yes" only if ALL are true:',
    '- no words are misread or replaced;',
    '- no words are omitted;',
    '- no words or sentences that are not in the reference are added;',
    '- every word and the whole sentence are intelligible.',
    'Answer "no" otherwise.',
    'Stuttering that repeats the same word several times is NOT "added words" and does not fail the check.',
    'Normal accent, linking, weak forms, and speaking rate are fine.',
  ].join('\n')
}

export interface SystemOneGateDeps {
  fetchImpl?: typeof fetch
  apiKey?: string
  model?: string
  endpoint?: string
  /** 降级到 Qwen ASR 时透传（测试可注桩） */
  asrDeps?: ContentDeps
}

function gateModelOf(deps?: SystemOneGateDeps): string {
  return deps?.model ?? env.ARK_MODEL ?? SYSTEM_ONE_GATE_MODEL
}

function gateEndpointOf(deps?: SystemOneGateDeps): string {
  return deps?.endpoint ?? env.ARK_ENDPOINT ?? SYSTEM_ONE_GATE_ENDPOINT
}

/** 调一次 System One；任何失败都返回 unknown（不抛），交给外层降级到 ASR。 */
async function judgeBySystemOne(args: {
  refText: string
  pcm: Uint8Array
  apiKey: string
  deps?: SystemOneGateDeps
}): Promise<ContentVerdict> {
  try {
    const wav = pcmToWav(args.pcm, 16000, 1, 16)
    const audioUrl = 'data:audio/wav;base64,' + Buffer.from(wav).toString('base64')
    const started = Date.now()
    const res = await (args.deps?.fetchImpl ?? fetch)(gateEndpointOf(args.deps), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${args.apiKey}`,
        'Content-Type': 'application/json',
        'ark-beta-systemone-api': 'true',
      },
      body: JSON.stringify({
        model: gateModelOf(args.deps),
        state: [
          { type: 'text', text: systemOneGatePrompt(args.refText) },
          { type: 'audio', audio_url: audioUrl },
        ],
        questions: {
          pass: {
            type: 'choice',
            instructions: 'Does the recording read the reference sentence completely and correctly?',
            criteria: {
              yes: 'No misread, added, or missing words; every word and the whole sentence are intelligible. Stuttering that repeats the same word is allowed.',
              no: 'Any misread, added, or missing word, or any word / the whole sentence is unintelligible.',
            },
          },
        },
      }),
      signal: AbortSignal.timeout(SYSTEM_ONE_GATE_TIMEOUT_MS),
    })
    const ms = Date.now() - started
    if (!res.ok) {
      console.warn(`[content-gate] System One HTTP ${res.status}，降级到 ASR（${ms}ms）`)
      return { verdict: 'unknown', gate: 'systemone' }
    }
    const json = (await res.json()) as {
      answers?: { pass?: { choice?: string; probabilities?: Record<string, number> } }
      usage?: { input_tokens?: number; output_tokens?: number }
    }
    const answer = json.answers?.pass
    const choice = String(answer?.choice ?? '').trim().toLowerCase()
    console.log(
      `[content-gate] systemone choice=${choice || '?'} prob=${JSON.stringify(answer?.probabilities ?? {})}` +
        ` ms=${ms} in=${json.usage?.input_tokens ?? '?'} out=${json.usage?.output_tokens ?? '?'}`,
    )
    if (choice === 'yes') return { verdict: 'match', gate: 'systemone' }
    if (choice === 'no') {
      return { verdict: 'mismatch', gate: 'systemone', detail: CONTENT_GATE_MISMATCH_DETAIL }
    }
    return { verdict: 'unknown', gate: 'systemone' }
  } catch (err) {
    console.warn('[content-gate] System One 调用失败，降级到 ASR：' + (err as Error).message)
    return { verdict: 'unknown', gate: 'systemone' }
  }
}

/**
 * 内容门槛统一入口：优先 System One 单 yes/no；不可用时自动降级 Qwen ASR 文本比对。
 * 只有 `verdict === 'match'` 才允许进入讯飞评分；`mismatch` 不调讯飞；`unknown` 按网络失败重试。
 */
export async function judgeReadingContentGate(args: {
  refText: string
  pcm: Uint8Array
  deps?: SystemOneGateDeps
}): Promise<ContentVerdict> {
  const key = args.deps?.apiKey ?? env.ARK_API_KEY
  if (key) {
    const v = await judgeBySystemOne({ refText: args.refText, pcm: args.pcm, apiKey: key, ...(args.deps ? { deps: args.deps } : {}) })
    if (v.verdict !== 'unknown') return v
    console.warn('[content-gate] System One 无结论，降级到 ASR 文本门槛')
  } else {
    console.warn('[content-gate] 未配置 ARK_API_KEY，跳过 System One，降级到 ASR 文本门槛')
  }
  const asr = await judgeReadingContent({
    refText: args.refText,
    pcm: args.pcm,
    ...(args.deps?.asrDeps ? { deps: args.deps.asrDeps } : {}),
  })
  return { ...asr, gate: 'asr' }
}
