import fs from 'node:fs'
import path from 'node:path'
import { XfyunEngine } from '../../apps/server/src/engines/xfyun'
import { normalizeAudio } from '../../apps/server/src/services/audio'
import { env } from '../../apps/server/src/env'
import { compareProsody, f0Track, pcmInt16ToFloat32, scoreSentence } from '../../packages/shared/src/index'

const root = path.dirname(new URL(import.meta.url).pathname)
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data/participation-snapshot.json'), 'utf8'))
const article = JSON.parse(fs.readFileSync(path.join(root, 'data/article.json'), 'utf8')).data
const text: string = article.text
const referenceWordCount = article.words.length

const engine = new XfyunEngine({
  appId: env.XFYUN_APP_ID as string,
  apiKey: env.XFYUN_API_KEY as string,
  apiSecret: env.XFYUN_API_SECRET as string,
})

const refAudio = await normalizeAudio(new Uint8Array(fs.readFileSync(path.join(root, 'audio/reference.mp3'))))
const refF0 = f0Track(pcmInt16ToFloat32(refAudio.pcm))

const out: any[] = []
for (const p of manifest.participants) {
  if (fs.existsSync(path.join(root, `data/participant-${p.rank}.json`))) {
    console.log('skip existing', p.rank)
    const existing = JSON.parse(fs.readFileSync(path.join(root, `data/participant-${p.rank}.json`), 'utf8'))
    out.push(existing)
    continue
  }
  const mp3 = new Uint8Array(fs.readFileSync(path.join(root, p.audioFile)))
  const audio = await normalizeAudio(mp3)
  const userF0 = f0Track(pcmInt16ToFloat32(audio.pcm))
  const prosody = compareProsody(userF0, refF0)
  const t0 = Date.now()
  let result: any
  let error: string | null = null
  try {
    result = await engine.score({ refText: text, audio: audio.pcm })
  } catch (e) {
    error = (e as Error).message
  }
  const record: any = {
    rank: p.rank,
    nickname: p.nickname,
    pid: p.pid,
    sid: p.sid,
    devScore: p.devScore,
    audioDurationMs: Math.round((audio.pcm.byteLength / 32000) * 1000),
    pitch: prosody ? { score: prosody.score, contour: prosody.contour, range: prosody.range, final: prosody.final } : null,
    userF0Frames: userF0.length,
    refF0Frames: refF0.length,
    seconds: (Date.now() - t0) / 1000,
    error,
    result,
  }
  if (result) {
    // 现行 v4 复用（对照用）
    record.v4 = scoreSentence(result.words ?? [], {
      ...result.dimensions,
      syllableErrorRate: result.syllableErrorRate,
      referenceWordCount,
      ...(prosody ? { pitch: prosody.score } : {}),
    })
  }
  fs.writeFileSync(path.join(root, `data/participant-${p.rank}.json`), JSON.stringify(record))
  out.push(record)
  console.log(
    'rank', p.rank, p.nickname, error ?? '',
    result?.dimensions ? JSON.stringify(result.dimensions) : '',
    'syllErr', result?.syllableErrorRate,
    'pitch', prosody?.score,
    'words', result?.words?.length,
  )
}

// 小汇总（新口径只算：准确度扣音节错、标准度扣 pitch、其余不启用）
const summary = out.map((r: any) => {
  if (!r.result) return { rank: r.rank, nickname: r.nickname, pid: r.pid, error: r.error }
  const d = r.result.dimensions ?? {}
  const words = (r.result.words ?? []).filter((w: any) => w.word && !['sil', 'silv', 'fil'].includes(w.word.toLowerCase()))
  const sylls = words.flatMap((w: any) => w.sylls ?? [])
  const errSylls = sylls.filter((s: any) => s.err === 1 || s.err === 2049)
  const errRate = sylls.length ? errSylls.length / sylls.length : 0
  const accAdj = Math.max(0, Math.min(100, (d.accuracy ?? 0) - 1.0 * errRate * 100))
  const stdAdj = Math.max(0, Math.min(100, (d.standard ?? 0) - (r.pitch ? 0.02 * (100 - r.pitch.score) : 0)))
  const fluAdj = d.fluency ?? 0
  const integrity = d.integrity ?? 0
  const newScore = Math.max(0, Math.min(100, 0.5 * stdAdj + 0.25 * accAdj + 0.25 * fluAdj - (100 - integrity)))
  const omitted = words.filter((w: any) => w.dp === 'omission')
  const inserted = words.filter((w: any) => w.dp === 'insertion')
  const repeated = words.filter((w: any) => w.dp === 'repetition')
  const hardWrong = words.filter((w: any) => w.dp === 'mispronunciation' || (w.sylls ?? []).some((s: any) => s.err === 1 || s.err === 2049))
  return {
    rank: r.rank, nickname: r.nickname, pid: r.pid, devScore: r.devScore,
    audioDurationMs: r.audioDurationMs,
    dims: d, pitch: r.pitch?.score,
    words: words.length, referenceWordCount,
    sylls: sylls.length, errSylls: errSylls.length, errorRate: errRate,
    hardWrong: hardWrong.map((w: any) => w.word), errSyllTexts: errSylls.map((s: any) => `${s.text}(${Math.round(s.score)}分,err=${s.err})`),
    omissions: omitted.map((w: any) => w.word), insertions: inserted.map((w: any) => w.word), repetitions: repeated.map((w: any) => w.word),
    missed: omitted.length, allWords: words.length,
    gwppOnly: words.filter((w: any) => w.dp === 'normal' && !(w.sylls ?? []).some((s: any) => s.err === 1 || s.err === 2049) && (w.phones ?? []).some((p: any) => p.gwpp < -4)).map((w: any) => w.word),
    adj: { standard: stdAdj, accuracy: accAdj, fluency: fluAdj, integrity },
    newScore,
    v4: r.v4?.score,
    v4parts: r.v4,
    error: r.error ?? null,
  }
})
fs.writeFileSync(path.join(root, 'data/summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary, null, 2))
