#!/usr/bin/env node
/**
 * 用讯飞 ISE 给 21 条标准 TTS 锚点（Donna_v3.1）打三维分，供和 System One 的锚点结果对照。
 *
 *   cd apps/server && APP_ENV=local pnpm exec tsx ../../reports/system-one-xfyun-pilot-2026-12-25/score-anchors-xfyun.ts
 *
 * 只读 standard-anchor-manifest.json / standard-audio；写 xfyun-standard-anchor-runs.json。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { XfyunEngine } from '../../apps/server/src/engines/xfyun.ts'
import { env } from '../../apps/server/src/env.ts'

const dir = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(dir, 'standard-anchor-manifest.json'), 'utf8'))
const engine = new XfyunEngine({
  appId: env.XFYUN_APP_ID!,
  apiKey: env.XFYUN_API_KEY!,
  apiSecret: env.XFYUN_API_SECRET!,
})

const pcmDir = join(tmpdir(), 'jushuo-anchor-pcm')
mkdirSync(pcmDir, { recursive: true })
const out = []

for (const it of manifest.items) {
  const pcmPath = join(pcmDir, it.articleId + '.pcm')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, it.audioFile), '-ar', '16000', '-ac', '1', '-f', 's16le', pcmPath])
  const t0 = Date.now()
  try {
    const r = await engine.score({ refText: it.referenceText, audio: new Uint8Array(readFileSync(pcmPath)) })
    out.push({ id: it.submissionId, articleId: it.articleId, tts: it.voice, total: r.total, dimensions: r.dimensions ?? null, ms: Date.now() - t0 })
    console.log('OK', it.articleId, r.total?.toFixed?.(2), JSON.stringify(r.dimensions), Date.now() - t0 + 'ms')
  } catch (e) {
    console.log('ERR', it.articleId, (e as Error).message)
    out.push({ id: it.submissionId, articleId: it.articleId, error: (e as Error).message })
  }
}

writeFileSync(join(dir, 'xfyun-standard-anchor-runs.json'), JSON.stringify({ model: 'xfyun ISE', count: out.length, runs: out }, null, 2))
console.log('wrote xfyun-standard-anchor-runs.json:', out.length, 'items')
