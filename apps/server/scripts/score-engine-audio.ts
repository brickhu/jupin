#!/usr/bin/env tsx
/**
 * 用**当前 ENGINE**跑一段裸 PCM，打印引擎原始分 + 我们的新公式分。
 *
 *   APP_ENV=local ENGINE=youdao \
 *   pnpm --filter @jushuo/server exec tsx scripts/score-engine-audio.ts \
 *     /tmp/standard.pcm "Figure out what you like. Try to become the best in the world of it."
 */
import { readFileSync } from 'node:fs'

import { formatScore, scoreSentence } from '@jushuo/shared'

import { getEngine } from '../src/engines'

const pcmPath = process.argv[2]
const refText = process.argv[3]
if (!pcmPath || !refText) {
  console.error('用法：tsx scripts/score-engine-audio.ts <裸PCM> "<参考文本>"')
  process.exit(1)
}

const audio = new Uint8Array(readFileSync(pcmPath))
const engine = getEngine()
const result = await engine.score({ refText, audio })
const refCount = refText.trim().split(/\s+/).length
const breakdown = scoreSentence(result.words ?? [], {
  ...(result.dimensions ?? {}),
  referenceWordCount: refCount,
})

console.log('engine=' + engine.name + ' total=' + result.total.toFixed(5))
console.log('dimensions=' + JSON.stringify(result.dimensions))
console.log('words=' + (result.words?.length ?? 0))
console.log('our=' + (breakdown ? formatScore(breakdown.score) : '—') + ' ' + JSON.stringify(breakdown))
