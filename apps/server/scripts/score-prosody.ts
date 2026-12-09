#!/usr/bin/env tsx
/**
 * 整句语调（Prosody）原型：用户录音 vs 标准音。
 *
 *   pnpm --filter @jushuo/server exec tsx scripts/score-prosody.ts \
 *     /tmp/user.mp3 content/audio/<articleId>.mp3
 *
 * ⚠️ 这是**离线试验**，不接生产打分链路；用来判断 F0 对比能不能区分
 *    「母语/标准音」与「学习者录音」，以及三个子分的量级是否合理。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { compareProsody, f0Track } from '@jushuo/shared'

function pcmOf(path: string): Float32Array {
  const out = '/tmp/prosody-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.pcm'
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-ar', '16000', '-ac', '1', '-f', 's16le', out])
  const buf = readFileSync(out)
  const pcm = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2))
  const f = new Float32Array(pcm.length)
  for (let i = 0; i < pcm.length; i++) f[i] = (pcm[i] as number) / 32768
  return f
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)] ?? 0
}

const userPath = process.argv[2]
const refPath = process.argv[3]
if (!userPath || !refPath) {
  console.error('用法：tsx scripts/score-prosody.ts <用户录音> <标准音>')
  process.exit(1)
}

const user = f0Track(pcmOf(userPath))
const ref = f0Track(pcmOf(refPath))
const uf = user.filter((f) => f.f0 !== null).map((f) => f.f0 as number)
const rf = ref.filter((f) => f.f0 !== null).map((f) => f.f0 as number)
const r = compareProsody(user, ref)

console.log('用户：' + userPath)
console.log('参考：' + refPath)
console.log('用户 voiced 帧：' + uf.length + '，中位 F0：' + median(uf).toFixed(1) + 'Hz')
console.log('参考 voiced 帧：' + rf.length + '，中位 F0：' + median(rf).toFixed(1) + 'Hz')
if (!r) {
  console.log('Prosody：无法计算（voiced 帧不足）')
  process.exit(0)
}
console.log(
  'Prosody：' + r.score.toFixed(1) +
  '（曲线 ' + r.contour.toFixed(1) +
  ' / 音域 ' + r.range.toFixed(1) +
  ' / 句末 ' + r.final.toFixed(1) + '）',
)
console.log(
  '音域：用户 ' + r.userRange.toFixed(1) + ' 半音，参考 ' + r.referenceRange.toFixed(1) +
  '；句末斜率：用户 ' + r.userFinalSlope.toFixed(2) + '，参考 ' + r.referenceFinalSlope.toFixed(2) +
  '；DTW 距离 ' + r.distance.toFixed(2),
)
