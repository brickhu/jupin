#!/usr/bin/env node
/**
 * System One × 讯飞评分替换 pilot —— System One 侧跑分。
 *
 *   node reports/system-one-xfyun-pilot-2026-12-25/run-system-one.mjs [--repeats 3]
 *     [--rubric rubric-v1.json] [--out system-one-runs.json] [--raw system-one]
 *     [--manifest manifest.json]
 *
 * 只读 manifest.json / rubric / audio/*.mp3；把原始响应写到 raw/<raw>/。
 * 不接线上、不写数据库。API key 只从仓库根 .env.local 的 ARK_API_KEY 读取，永不落盘。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const root = join(dir, '..', '..')
const args = process.argv.slice(2)
const argOf = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const repeatsArg = args.indexOf('--repeats')
const repeats = repeatsArg >= 0 ? Number(args[repeatsArg + 1]) : 3
if (!Number.isInteger(repeats) || repeats < 1) throw new Error('--repeats 必须是正整数')
const rubricFile = argOf('--rubric', 'rubric-v1.json')
const outName = argOf('--out', 'system-one-runs.json')
const rawName = argOf('--raw', 'system-one')
const manifestFile = argOf('--manifest', 'manifest.json')

const manifest = JSON.parse(readFileSync(join(dir, manifestFile), 'utf8'))
const rubric = JSON.parse(readFileSync(join(dir, rubricFile), 'utf8'))
const env = Object.fromEntries(
  readFileSync(join(root, '.env.local'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/\r$/, '')]),
)
const apiKey = env.ARK_API_KEY
if (!apiKey) throw new Error('缺 ARK_API_KEY')
const model = env.ARK_MODEL || 'doubao-seed-2-1-lite-260915'
const endpoint = 'https://ark.cn-beijing.volces.com/api/v1/systemone'

const rawDir = join(dir, 'raw', rawName)
mkdirSync(rawDir, { recursive: true })
const outFile = join(dir, outName)
const previous = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : { runs: [] }
const done = new Set(previous.runs.filter((r) => r.ok).map((r) => `${r.submissionId}:${r.run}`))

function stateOf(item) {
  return [
    { type: 'text', text: `${rubric.stateIntro}\n\nReference sentence:\n${item.referenceText}` },
    { type: 'audio', audio_url: 'data:audio/mpeg;base64,' + readFileSync(join(dir, item.audioFile)).toString('base64') },
  ]
}

function questionsOf() {
  const out = {}
  for (const [id, q] of Object.entries(rubric.questions)) {
    out[id] = { type: 'score', instructions: q.instructions, criteria: q.criteria }
  }
  return out
}

async function callOne(item, run) {
  const started = Date.now()
  let httpStatus = null
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'ark-beta-systemone-api': 'true',
      },
      body: JSON.stringify({ model, state: stateOf(item), questions: questionsOf() }),
      signal: AbortSignal.timeout(120_000),
    })
    httpStatus = res.status
    const text = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`)
    const json = JSON.parse(text)
    writeFileSync(join(rawDir, `${item.submissionId}.run${run}.json`), text)
    const scores = Object.fromEntries(
      Object.entries(json.answers ?? {}).map(([k, v]) => [k, v && typeof v === 'object' ? { score: v.score, confidence: v.confidence, probabilities: v.probabilities } : v]),
    )
    return { submissionId: item.submissionId, run, ok: true, httpStatus, latencyMs: Date.now() - started, model, scores, usage: json.usage ?? null }
  } catch (err) {
    return { submissionId: item.submissionId, run, ok: false, httpStatus, latencyMs: Date.now() - started, error: String(err?.message ?? err) }
  }
}

const jobs = []
for (const item of manifest.items) {
  for (let run = 1; run <= repeats; run++) {
    if (!done.has(`${item.submissionId}:${run}`)) jobs.push({ item, run })
  }
}
console.log(`待跑 ${jobs.length} 次（共 ${manifest.items.length} 条 × ${repeats} 轮；已完成 ${done.size}）`)

const concurrency = 4
let cursor = 0
const fresh = []
async function worker() {
  while (cursor < jobs.length) {
    const job = jobs[cursor++]
    const r = await callOne(job.item, job.run)
    fresh.push(r)
    console.log(`${r.ok ? 'OK ' : 'ERR'} ${r.submissionId} run${r.run} ${r.latencyMs}ms${r.ok ? '' : ' ' + r.error}`)
  }
}
await Promise.all(Array.from({ length: concurrency }, worker))

const all = [...previous.runs, ...fresh]
all.sort((a, b) => a.submissionId.localeCompare(b.submissionId) || a.run - b.run)
writeFileSync(outFile, JSON.stringify({ model, rubricId: rubric.id, repeats, runs: all }, null, 2))
const ok = fresh.filter((r) => r.ok)
console.log(`完成：成功 ${ok.length} / ${fresh.length}${ok.length ? '，均延迟 ' + Math.round(ok.reduce((s, r) => s + r.latencyMs, 0) / ok.length) + 'ms' : ''}`)
