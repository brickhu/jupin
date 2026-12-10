import { createHash, randomUUID } from 'node:crypto'

import { EngineRejectedError } from './types'
import type { ScoreDimensions, ScoreEngine, ScoreOptions, ScoreResult, WordPhone, WordScore } from './types'

/**
 * 有道智云「语音评测」HTTP `iseapi`。
 *
 * ⚠️ 这是**按次计费**的语音评测，不是实时流式 `stream_capt`。
 *    我们只取它的：
 *      · overall / pronunciation / fluency / integrity
 *      · 词级 pronunciation + start/end
 *      · 音素级 judge / calibration / prominence / stress
 *
 * ⚠️ 有道**没有 standard / prosody**；`dimensions.standard` 填 0 只是占位，
 *    新评分公式不再使用它（见 shared/scoring.ts）。
 */
const ISEAPI = 'https://openapi.youdao.com/iseapi'

type YoudaoJson = {
  errorCode?: string | number
  overall?: number | string
  pronunciation?: number | string
  fluency?: number | string
  integrity?: number | string
  speed?: number | string
  words?: Array<{
    word?: string
    IPA?: string
    pronunciation?: number | string
    start?: number | string
    end?: number | string
    phonemes?: Array<{
      phoneme?: string
      pronunciation?: number | string
      judge?: boolean | string | number
      calibration?: string
      prominence?: number | string
      stressRef?: boolean
      stressDetect?: boolean
      start?: number | string
      end?: number | string
    }>
  }>
}

function numberOr(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function wavOf(pcm: Uint8Array): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, Buffer.from(pcm)])
}

function isTrue(v: unknown): boolean {
  return v === true || v === 'true' || v === 1 || v === '1'
}

/** 解析有道原始 JSON → 我们的 ScoreResult（导出给单测） */
export function parseYoudaoResponse(json: YoudaoJson): ScoreResult {
  const accuracy = numberOr(json.pronunciation)
  const fluency = numberOr(json.fluency)
  const integrity = numberOr(json.integrity)
  const total = numberOr(json.overall, accuracy)

  const dimensions: ScoreDimensions = {
    accuracy,
    fluency,
    // 有道没有标准度；新公式不使用 standard，这里只占位
    standard: 0,
    integrity,
  }

  const words: WordScore[] = (json.words ?? []).map((w) => {
    const phonemes = w.phonemes ?? []
    const badPhones = phonemes.filter((p) => !isTrue(p.judge)).map((p) => String(p.phoneme ?? '')).filter(Boolean)
    const phones: WordPhone[] = phonemes.map((p) => ({
      text: String(p.phoneme ?? ''),
      dp: isTrue(p.judge) ? 0 : 128,
      score: numberOr(p.pronunciation),
      judge: isTrue(p.judge),
      ...(p.calibration ? { calibration: String(p.calibration) } : {}),
      prominence: numberOr(p.prominence),
      stressRef: isTrue(p.stressRef),
      stressDetect: isTrue(p.stressDetect),
      startMs: Math.round(numberOr(p.start) * 1000),
      endMs: Math.round(numberOr(p.end) * 1000),
    }))
    return {
      word: String(w.word ?? ''),
      score: numberOr(w.pronunciation),
      ...(w.IPA ? { ipa: String(w.IPA) } : {}),
      dp: badPhones.length > 0 ? 'mispronunciation' : 'normal',
      startMs: Math.round(numberOr(w.start) * 1000),
      endMs: Math.round(numberOr(w.end) * 1000),
      ...(badPhones.length ? { badPhones } : {}),
      ...(phones.length ? { phones } : {}),
    }
  })

  return {
    total,
    dimensions,
    words,
    raw: JSON.stringify(json),
  }
}

export class YoudaoEngine implements ScoreEngine {
  readonly name = 'youdao'

  constructor(private readonly cfg: { appKey: string; appSecret: string }) {}

  async score({ refText, audio }: ScoreOptions): Promise<ScoreResult> {
    const appKey = this.cfg.appKey
    const appSecret = this.cfg.appSecret
    if (!appKey || !appSecret) throw new Error('有道引擎缺少 YDS_APP_KEY / YDS_APP_SECRET')

    const q = wavOf(audio).toString('base64')
    const salt = randomUUID()
    const curtime = String(Math.floor(Date.now() / 1000))
    // iseapi v2：input 是 q 的「前 10 + 长度 + 后 10」
    const input = q.length > 20 ? q.slice(0, 10) + q.length + q.slice(-10) : q
    const sign = createHash('sha256').update(appKey + input + salt + curtime + appSecret).digest('hex')
    const body = new URLSearchParams({
      q,
      text: refText,
      langType: 'en',
      appKey,
      salt,
      curtime,
      sign,
      signType: 'v2',
      format: 'wav',
      rate: '16000',
      channel: '1',
      type: '1',
    })

    const res = await fetch(ISEAPI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    if (!res.ok) throw new Error(`有道 HTTP ${res.status}`)
    const json = (await res.json()) as YoudaoJson

    const code = String(json.errorCode ?? '')
    if (code !== '0') {
      /**
       * 9301 = 识别失败；这类是「引擎答了，但这段音频不构成有效朗读」。
       * 其它错误按基础设施异常处理；不要把所有错误都扣用户能量。
       */
      if (code === '9301') {
        throw new EngineRejectedError('有道没有识别出有效语音', 'VOICE_NOT_DETECTED')
      }
      throw new Error(`有道 errorCode=${code}`)
    }
    return parseYoudaoResponse(json)
  }
}
