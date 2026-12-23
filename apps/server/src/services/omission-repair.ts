import { COMPLETENESS_MIN, pcmToWav } from '@jushuo/shared'
import { env } from '../env'
import type { WordScore } from '../engines/types'

/**
 * 讯飞**原始**完整度 90–99 时的「假漏读」复核。
 *
 * 只在三件事同时成立时才有必要花钱：
 *   1. 原始完整度在 [90, 99]（历史门槛区间；v8 起完整度不再是有效性门槛）；
 *   2. 词级节点真的是省略：dp=omission、时长为 0、词分 0；
 *   3. 另一个引擎此前把该词读出来了（本函数用 System One 的 choice）。
 *
 * 用户 2026-12-16 定下的问法：整句音频 + 原文 + 「第 N 个 word」；选择只有
 * 「读了 / 漏读」。弱读、连读都算读了。不能只发 0 时长片段（根本没东西可切）。
 */

export interface OmissionCandidate {
  /** words 数组中的位置 */
  index: number
  word: string
  /** 原文里第几个同形词（1-based；to 有两个时必须分得清） */
  ordinal: number
}

/** 判定为「读了」之后，不能把这些词按 0 分留在词均 / 音节均的分母里。 */
export interface OmissionRepairOutcome {
  fixed: OmissionCandidate[]
  /** 修复后的完整度（已 <=100） */
  integrity: number
  /** 排除被修复词后的词均（0–100） */
  wordMean: number
  /** 排除被修复词及其音节后的音节均（0–100；没有音节时为 undefined） */
  syllableMean: number | undefined
}

export function omissionCandidates(words: WordScore[]): OmissionCandidate[] {
  const out: OmissionCandidate[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    // ⚠️ 「0 时长」是 start == end（不是它们都为 0）：讯飞实测的假漏读 to 是
    //    beg_pos=end_pos=58 → startMs=endMs=580ms。
    if (!w || w.dp !== 'omission' || w.startMs !== w.endMs) continue
    // ⚠️ 不只看 dp：真正的 0 时长 omission 才有误判嫌疑。讯飞有的重复/替换
    //    节点也会有 dp !== normal，但不是这轮的修复对象。
    if (w.word.toLowerCase() === 'sil' || w.word.toLowerCase() === 'fil') continue
    const target = w.word.toLowerCase()
    let ordinal = 1
    for (let j = 0; j < i; j++) {
      if ((words[j]?.word ?? '').toLowerCase() === target) ordinal++
    }
    out.push({ index: i, word: w.word, ordinal })
  }
  return out
}

/** 计算修复后的三个均值（纯函数，单测可钉） */
export function repairMetrics(
  words: WordScore[],
  fixed: OmissionCandidate[],
  rawIntegrity: number,
  referenceWordCount: number,
): OmissionRepairOutcome {
  const fixedSet = new Set(fixed.map((f) => f.index))
  const kept = words.filter((_, i) => !fixedSet.has(i))
  const ref = referenceWordCount > 0 ? referenceWordCount : words.length
  // 词均按「讯飞返回的词」平均（与显示口径一致）：被修复的假漏读词连分母一起去掉
  const wordMean = kept.length
    ? kept.reduce((sum, w) => sum + w.score, 0) / kept.length
    : undefined
  const syllScores = kept.flatMap((w) => (w.sylls ?? []).map((s) => s.score)).filter(Number.isFinite)
  const syllableMean = syllScores.length
    ? syllScores.reduce((a, b) => a + b, 0) / syllScores.length
    : undefined
  const integrity = Math.min(100, rawIntegrity + (fixed.length / ref) * 100)
  return {
    fixed,
    integrity,
    wordMean: wordMean === undefined ? 0 : Math.max(0, Math.min(100, wordMean)),
    syllableMean,
  }
}

export function omissionPrompt(refText: string, c: OmissionCandidate): string {
  return (
    `这段录音朗读的是下面这句英文：\n${refText}\n\n` +
    `问题只针对原文中第 ${c.ordinal} 个 “${c.word}”。` +
    `它在录音里是读出来了（弱读、连读也算读出来了），还是完全漏读？`
  )
}

export type OmissionJudgement = 'present' | 'missing' | 'unknown'

export interface JudgeDeps {
  fetchImpl?: typeof fetch
  apiKey?: string
  model?: string
  endpoint?: string
}

/** 只问一个 choice；没有 ARK_API_KEY 或响应异常一律 unknown，调用方保持原判。 */
export async function judgeOmission(args: {
  refText: string
  candidate: OmissionCandidate
  pcm: Uint8Array
  deps?: JudgeDeps
}): Promise<OmissionJudgement> {
  const key = args.deps?.apiKey ?? env.ARK_API_KEY
  if (!key) return 'unknown'
  const endpoint =
    args.deps?.endpoint ?? env.ARK_ENDPOINT ?? 'https://ark.cn-beijing.volces.com/api/v1/systemone'
  const model = args.deps?.model ?? env.ARK_MODEL ?? 'doubao-seed-2-1-lite-260915'
  const wav = pcmToWav(args.pcm, 16000, 1, 16)
  const audioUrl = 'data:audio/wav;base64,' + Buffer.from(wav).toString('base64')
  const body = {
    model,
    state: [
      { type: 'text', text: omissionPrompt(args.refText, args.candidate) },
      { type: 'audio', audio_url: audioUrl },
    ],
    questions: {
      word_present: {
        type: 'choice',
        instructions: `原文中第 ${args.candidate.ordinal} 个 “${args.candidate.word}” 是读出来了，还是完全漏读？`,
        criteria: {
          读了: '读出来了；弱读或连读都算读出来了',
          漏读: '完全没读出来',
        },
      },
    },
  }
  try {
    const res = await (args.deps?.fetchImpl ?? fetch)(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'ark-beta-systemone-api': 'true',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      console.warn(`[omission-repair] System One HTTP ${res.status}，保留讯飞原判`)
      return 'unknown'
    }
    const json = (await res.json()) as {
      answers?: { word_present?: { choice?: string } }
    }
    const choice = json.answers?.word_present?.choice
    if (choice === '读了') return 'present'
    if (choice === '漏读') return 'missing'
    return 'unknown'
  } catch (err) {
    console.warn('[omission-repair] System One 复核失败，保留讯飞原判：' + (err as Error).message)
    return 'unknown'
  }
}

/**
 * 原始完整度 90–99 才调用。只修「System One 判定读了」的 0 时长 omission；
 * 判“漏读”或 unknown 时一个都不动。失败绝不抛给主评分。
 */
export async function repairOmissions(args: {
  words: WordScore[]
  refText: string
  pcm: Uint8Array
  rawIntegrity: number
  referenceWordCount: number
  deps?: JudgeDeps
}): Promise<OmissionRepairOutcome | null> {
  if (args.rawIntegrity < COMPLETENESS_MIN || args.rawIntegrity > 99) return null
  const candidates = omissionCandidates(args.words)
  if (candidates.length === 0) return null
  const fixed: OmissionCandidate[] = []
  for (const c of candidates) {
    const verdict = await judgeOmission({
      refText: args.refText,
      candidate: c,
      pcm: args.pcm,
      ...(args.deps ? { deps: args.deps } : {}),
    })
    if (verdict === 'present') fixed.push(c)
  }
  if (fixed.length === 0) return null
  return repairMetrics(args.words, fixed, args.rawIntegrity, args.referenceWordCount)
}
