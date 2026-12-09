#!/usr/bin/env tsx
/**
 * 给一条标准音跑讯飞 ISE，并按我们的权重算总分 —— 用来对照「原始分 vs 我们的分」。
 *
 *   pnpm --filter @jushuo/server exec tsx scripts/score-standard-audio.ts \
 *     /tmp/standard.pcm "Figure out what you like. Try to become the best in the world of it."
 *
 * ⚠️ 入参必须是 16k / 16bit / mono 裸 PCM（无 WAV 头）。
 *    先转：ffmpeg -i standard.mp3 -ar 16000 -ac 1 -f s16le /tmp/standard.pcm
 */
import { readFileSync } from 'node:fs'

import { scoreSentence, speechGaps } from '@jushuo/shared'

import { env } from '../src/env'
import { XfyunEngine } from '../src/engines/xfyun'

const pcmPath = process.argv[2]
const refText = process.argv[3]
if (!pcmPath || !refText) {
  console.error('用法：tsx scripts/score-standard-audio.ts <裸PCM> "<参考文本>"')
  process.exit(1)
}

const engine = new XfyunEngine({
  appId: env.XFYUN_APP_ID ?? '',
  apiKey: env.XFYUN_API_KEY ?? '',
  apiSecret: env.XFYUN_API_SECRET ?? '',
})
const audio = new Uint8Array(readFileSync(pcmPath))
const result = await engine.score({ refText, audio })
const dims = result.dimensions
const words = result.words ?? []
const gaps = speechGaps(words)
const breakdown = scoreSentence(words, {
  ...(dims ?? {}),
  longGapCount: gaps.longGapCount,
  longestGapMs: gaps.longestGapMs,
})
const scores = words.map((w) => w.score)
const green = scores.filter((v) => v >= 85).length
const yellow = scores.filter((v) => v >= 60 && v < 85).length
const red = scores.filter((v) => v < 60).length
const fmt = (v: number | undefined): string => (v === undefined ? '—' : v.toFixed(1))
const raw = dims
  ? (0.6 * dims.accuracy + 0.3 * dims.fluency + 0.1 * dims.standard) * (dims.integrity / 100)
  : result.total

console.log('音频：' + audio.byteLength + ' 字节（~' + (audio.byteLength / 32000).toFixed(2) + 's）')
console.log('参考文本：' + refText)
console.log('')
console.log('讯飞四维：accuracy=' + fmt(dims?.accuracy) + ' fluency=' + fmt(dims?.fluency) + ' standard=' + fmt(dims?.standard) + ' integrity=' + fmt(dims?.integrity))
console.log('讯飞 total=' + fmt(result.total) + '（0.6a+0.3f+0.1s）×integrity = ' + fmt(raw) + '）')
console.log('我们的分=' + fmt(breakdown?.score) + '（' + JSON.stringify(breakdown) + '）')
console.log('逐词：' + words.length + ' 个，绿 ' + green + ' / 黄 ' + yellow + ' / 红 ' + red + '，均值 ' + fmt(scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined))
console.log('停顿：longGap=' + gaps.longGapCount + ' longest=' + gaps.longestGapMs + 'ms')
console.log('低分词：' + words.filter((w) => w.score < 85).map((w) => w.word + ':' + w.score.toFixed(1)).join(', '))
process.exit(0)
