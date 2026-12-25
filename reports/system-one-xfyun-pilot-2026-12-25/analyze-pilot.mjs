#!/usr/bin/env node
/**
 * 读 manifest / system-one-runs / ratings/*.json，算 pilot 的人评对照。
 *
 *   node reports/system-one-xfyun-pilot-2026-12-25/analyze-pilot.mjs
 *
 * n=24、单评审 → 这里只做描述统计；bootstrap 是逐题重采样的描述区间，不是产品结论。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const runs = JSON.parse(readFileSync(join(dir, 'system-one-runs.json'), 'utf8')).runs
const ratings = readdirSync(join(dir, 'ratings'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(dir, 'ratings', f), 'utf8')))
const raters = ratings.map((r) => r.rater)

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const round = (v, d = 3) => Number(v.toFixed(d))
const pearson = (a, b) => {
  const ma = mean(a), mb = mean(b)
  let n = 0, da = 0, db = 0
  for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2 }
  return n / Math.sqrt(da * db)
}
const ranks = (a) => {
  const idx = a.map((_, i) => i).sort((i, j) => a[i] - a[j])
  const out = Array(a.length)
  for (let k = 0; k < idx.length;) {
    let j = k + 1
    while (j < idx.length && a[idx[j]] === a[idx[k]]) j++
    const r = (k + j - 1) / 2 + 1
    for (let t = k; t < j; t++) out[idx[t]] = r
    k = j
  }
  return out
}
const spearman = (a, b) => pearson(ranks(a), ranks(b))
const mulberry32 = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const qwk = (a, b) => {
  const n = a.length, max = Math.max(...a, ...b)
  const o = Array.from({ length: max + 1 }, () => Array(max + 1).fill(0))
  for (let i = 0; i < n; i++) o[a[i]][b[i]]++
  const h = Array.from({ length: max + 1 }, () => 0), k = Array.from({ length: max + 1 }, () => 0)
  for (let i = 0; i < n; i++) { h[a[i]]++; k[b[i]]++ }
  let num = 0, den = 0
  for (let i = 0; i <= max; i++) for (let j = 0; j <= max; j++) {
    const w = (i - j) ** 2 / max ** 2
    num += w * o[i][j]; den += w * h[i] * k[j] / n
  }
  return 1 - num / den
}

const byItem = {}
for (const r of runs) if (r.ok) (byItem[r.submissionId] ??= []).push(r)

const rows = manifest.items.map((it) => {
  const rs = byItem[it.submissionId] ?? []
  const dim = (k) => mean(rs.map((r) => r.scores[k].score))
  const human = ratings.map((r) => r.ratings[it.submissionId]?.rating).filter(Number.isFinite)
  const overallRuns = rs.map((r) => r.scores.overall.score)
  return {
    index: it.index,
    id: it.submissionId,
    speaker: it.speaker,
    text: it.referenceText,
    human: mean(human),
    xfyunV9: it.xfyunV9,
    overall: dim('overall'),
    accuracy: dim('accuracy'),
    fluency: dim('fluency'),
    standard: dim('standard'),
    overallRuns,
    overallRange: Math.max(...overallRuns) - Math.min(...overallRuns),
    runs: rs.length,
  }
})

const cols = Object.fromEntries(['human', 'xfyunV9', 'overall', 'accuracy', 'fluency', 'standard'].map((k) => [k, rows.map((r) => r[k])]))
cols.combined = rows.map((r) => 0.55 * r.standard + 0.40 * r.fluency + 0.05 * r.accuracy)

const B = 20000
const rng = mulberry32(20261225)
const metrics = {}
for (const [name, arr] of Object.entries(cols)) {
  if (name === 'human') continue
  const bs = []
  for (let i = 0; i < B; i++) {
    const ix = Array.from({ length: rows.length }, () => Math.floor(rng() * rows.length))
    bs.push(spearman(ix.map((j) => cols.human[j]), ix.map((j) => arr[j])))
  }
  bs.sort((a, b) => a - b)
  metrics[name] = {
    pearson: round(pearson(cols.human, arr)),
    spearman: round(spearman(cols.human, arr)),
    spearmanBootstrap95: [round(bs[Math.floor(B * .025)]), round(bs[Math.floor(B * .975)])],
  }
}
metrics.xfyunV9.qwk10 = round(qwk(cols.human.map((x) => Math.round(x) - 1), cols.xfyunV9.map((x) => Math.max(0, Math.min(9, Math.round(x / 10) - 1)))))
metrics.overall.qwk10 = round(qwk(cols.human.map((x) => Math.round(x) - 1), cols.overall.map((x) => Math.max(0, Math.min(9, Math.round(x + 1) - 1)))))

const diffs = []
for (let i = 0; i < B; i++) {
  const ix = Array.from({ length: rows.length }, () => Math.floor(rng() * rows.length))
  diffs.push(
    spearman(ix.map((j) => cols.human[j]), ix.map((j) => cols.overall[j])) -
      spearman(ix.map((j) => cols.human[j]), ix.map((j) => cols.xfyunV9[j])),
  )
}
diffs.sort((a, b) => a - b)

const analysis = {
  generatedAt: new Date().toISOString(),
  n: rows.length,
  raters,
  human: { mean: round(mean(cols.human), 2), min: Math.min(...cols.human), max: Math.max(...cols.human), distribution: Object.fromEntries([...new Set(cols.human)].sort((a, b) => a - b).map((v) => [v, cols.human.filter((x) => x === v).length])) },
  systemOne: {
    mean: round(mean(cols.overall), 2), range: [round(Math.min(...cols.overall), 2), round(Math.max(...cols.overall), 2)],
    mean1to10: round(mean(cols.overall) + 1, 2),
    dims: { accuracy: round(mean(cols.accuracy), 2), fluency: round(mean(cols.fluency), 2), standard: round(mean(cols.standard), 2) },
    retest: { meanOverallRange: round(mean(rows.map((r) => r.overallRange)), 3), maxOverallRange: round(Math.max(...rows.map((r) => r.overallRange)), 2) },
  },
  xfyun: { mean: round(mean(cols.xfyunV9), 1), range: [Math.min(...cols.xfyunV9), Math.max(...cols.xfyunV9)] },
  metrics,
  paired: { spearmanDiffOverallMinusXfyun: round(spearman(cols.human, cols.overall) - spearman(cols.human, cols.xfyunV9)), bootstrap95: [round(diffs[Math.floor(B * .025)]), round(diffs[Math.floor(B * .975)])], pDiffLe0: round(diffs.filter((x) => x <= 0).length / B) },
  // 1–10 尺度下的平均偏差 / 绝对误差（跨毫尺比较只能描述量尺，不是排名优势）
  bias1to10: { xfyun: round(mean(cols.xfyunV9.map((v) => v / 10)) - mean(cols.human), 2), systemOne: round(mean(cols.overall) + 1 - mean(cols.human), 2) },
  rows,
}
writeFileSync(join(dir, 'analysis.json'), JSON.stringify(analysis, null, 2))

console.log(`rater：${raters.join(', ')} · n=${rows.length} · human mean=${analysis.human.mean} (${analysis.human.min}–${analysis.human.max})`)
console.log('与人工整体分的相关：')
for (const [k, m] of Object.entries(metrics)) console.log(`  ${k.padEnd(10)} pearson=${m.pearson} spearman=${m.spearman} CI=${m.spearmanBootstrap95.join('–')}${m.qwk10 !== undefined ? ' QWK=' + m.qwk10 : ''}`)
console.log(`  paired: overall − xfyun = ${analysis.paired.spearmanDiffOverallMinusXfyun}, CI ${analysis.paired.bootstrap95.join('–')}, p(diff≤0)=${analysis.paired.pDiffLe0}`)
console.log(`System One overall 3 轮平均极差 ${analysis.systemOne.retest.meanOverallRange} 档，最大 ${analysis.systemOne.retest.maxOverallRange}`)
console.log('写 analysis.json')
