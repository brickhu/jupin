import fs from 'node:fs'
import path from 'node:path'
import { repairOmissions, omissionCandidates } from '../../apps/server/src/services/omission-repair'
import { normalizeAudio } from '../../apps/server/src/services/audio'
import { env } from '../../apps/server/src/env'

const root = path.dirname(new URL(import.meta.url).pathname)
const rec = JSON.parse(fs.readFileSync(path.join(root, 'data/participant-1.json'), 'utf8'))
const article = JSON.parse(fs.readFileSync(path.join(root, 'data/article.json'), 'utf8')).data
console.log('ARK env?', !!env.ARK_API_KEY, env.ARK_MODEL, env.ARK_ENDPOINT)
console.log('candidates', JSON.stringify(omissionCandidates(rec.result.words)))
const audio = await normalizeAudio(new Uint8Array(fs.readFileSync(path.join(root, 'audio/participant-1.mp3'))))
const r = await repairOmissions({
  words: rec.result.words,
  refText: article.text,
  pcm: audio.pcm,
  rawIntegrity: rec.result.dimensions.integrity,
  referenceWordCount: article.words.length,
})
console.log('repair:', JSON.stringify(r, null, 2))
if (r) fs.writeFileSync(path.join(root, 'data/omission-repair-participant-1.json'), JSON.stringify(r, null, 2))
