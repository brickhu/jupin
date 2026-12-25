#!/usr/bin/env node
/**
 * 标准 TTS 锚点检查：两个引擎有没有把「标准音（Donna_v3.1）」排在真实用户录音之上？
 * 只看区分（AUC：随机取一条标准音 + 一条用户录音，引擎认为标准音更高的比例）。
 * 这是锚点 sanity check，不是人评金标对照；标准音本身还没有人工三维分。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const dims = ['standard', 'accuracy', 'fluency']
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const user = JSON.parse(readFileSync(join(dir, 'analysis-dims.json'), 'utf8')).rows
const soRuns = JSON.parse(readFileSync(join(dir, 'system-one-v2-standard-runs.json'), 'utf8')).runs
const xfRuns = JSON.parse(readFileSync(join(dir, 'xfyun-standard-anchor-runs.json'), 'utf8')).runs

const by = {}
for (const r of soRuns) if (r.ok) (by[r.submissionId] ??= []).push(r)
const soAnchor = Object.values(by).map((rs) => Object.fromEntries(dims.map((d) => [d, mean(rs.map((r) => r.scores[d].score))])))
const xfAnchor = xfRuns.filter((r) => r.dimensions).map((r) => r.dimensions)
const auc = (pos, neg) => pos.flatMap((p) => neg.map((n) => (p > n ? 1 : p === n ? 0.5 : 0))).reduce((a, b) => a + b, 0) / (pos.length * neg.length)

const out = {}
for (const d of dims) {
  const soA = soAnchor.map((x) => x[d])
  const soU = user.map((r) => r.systemOne[d])
  const xfA = xfAnchor.map((x) => x[d])
  const xfU = user.map((r) => r.xfyun[d])
  out[d] = {
    systemOne: { anchorMean0to9: +mean(soA).toFixed(2), userMean0to9: +mean(soU).toFixed(2), anchorAboveUserMean: soA.filter((v) => v > mean(soU)).length, auc: +auc(soA, soU).toFixed(3), anchorMin: +Math.min(...soA).toFixed(2), anchorMax: +Math.max(...soA).toFixed(2) },
    xfyun: { anchorMean: +mean(xfA).toFixed(1), userMean: +mean(xfU).toFixed(1), anchorAboveUserMean: xfA.filter((v) => v > mean(xfU)).length, auc: +auc(xfA, xfU).toFixed(3), anchorMin: Math.min(...xfA), anchorMax: Math.max(...xfA) },
  }
}
writeFileSync(join(dir, 'analysis-anchor.json'), JSON.stringify({ nAnchor: soAnchor.length, nUser: user.length, note: 'AUC = P(anchor scored above user); anchor = standard TTS Donna_v3.1, not human-rated', out }, null, 2))
for (const d of dims) console.log(d, JSON.stringify(out[d]))
