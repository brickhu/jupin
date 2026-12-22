import fs from 'node:fs'
import path from 'node:path'
import { XfyunEngine } from '../../apps/server/src/engines/xfyun'
import { normalizeAudio } from '../../apps/server/src/services/audio'
import { env } from '../../apps/server/src/env'

const root = path.dirname(new URL(import.meta.url).pathname)
const article = JSON.parse(fs.readFileSync(path.join(root, 'article.json'), 'utf8'))
const engine = new XfyunEngine({ appId: env.XFYUN_APP_ID as string, apiKey: env.XFYUN_API_KEY as string, apiSecret: env.XFYUN_API_SECRET as string })
const bytes = new Uint8Array(fs.readFileSync(path.join(root, 'standard.mp3')))
const audio = await normalizeAudio(bytes)
const t0 = Date.now()
const r = await engine.score({ refText: article.text, audio: audio.pcm })
fs.writeFileSync(path.join(root, 'standard-xfyun.json'), JSON.stringify(r, null, 2))
console.log('ms', Date.now() - t0, 'total', r.total, 'dims', JSON.stringify(r.dimensions), 'syllErr', r.syllableErrorRate)
for (const w of r.words ?? []) console.log(w.word, round(w.score), w.dp, w.badPhones ?? '', (w.sylls ?? []).map(s => `${s.text}:${round(s.score)}/${s.err}`).join(' '), 'gwpp', (w.phones ?? []).map(p => p.text + ':' + p.gwpp.toFixed(2)).join(' '))
function round(n: number) { return Math.round(n * 10) / 10 }
