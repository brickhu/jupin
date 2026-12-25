#!/usr/bin/env node
/**
 * 三维度 pilot：人评（1–10）对 System One v2 的三维（3 轮均值）与讯飞原维度分（0–100）。
 *
 *   node reports/system-one-xfyun-pilot-2026-12-25/analyze-dims-pilot.mjs
 *
 * n=24、单评审 → 只做描述统计 + 逐题 bootstrap 区间，不能当产品级结论。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const runs = JSON.parse(readFileSync(join(dir, 'system-one-v2-runs.json'), 'utf8')).runs
const rating = JSON.parse(readFileSync(join(dir, 'ratings', 'rater-1-dims.json'), 'utf8'))
const dims = ['standard', 'accuracy', 'fluency']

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

const byItem = {}
for (const r of runs) if (r.ok) (byItem[r.submissionId] ??= []).push(r)

const rows = manifest.items.map((it) => {
  const rs = byItem[it.submissionId] ?? []
  const so = Object.fromEntries(dims.map((d) => [d, mean(rs.map((r) => r.scores[d].score))]))
  const h = rating.ratings[it.submissionId]
  const ranges = Object.fromEntries(dims.map((d) => [d, Math.max(...rs.map((r) => r.scores[d].score)) - Math.min(...rs.map((r) => r.scores[d].score))]))
  return { index: it.index, id: it.submissionId, speaker: it.speaker, text: it.referenceText, human: h, systemOne: so, xfyun: it.xfyunParts, xfyunV9: it.xfyunV9, ranges, runs: rs.length }
})

const cols = (side, d) => rows.map((r) => r[side][d])
const B = 30000
const rng = mulberry32(0xdecc25)
const metrics = {}
for (const d of dims) {
  const H = cols('human', d), S = cols('systemOne', d), X = cols('xfyun', d)
  const sCI = [], xCI = [], dCI = []
  for (let i = 0; i < B; i++) {
    const ix = Array.from({ length: rows.length }, () => Math.floor(rng() * rows.length))
    const hh = ix.map((j) => H[j]), ss = ix.map((j) => S[j]), xx = ix.map((j) => X[j])
    sCI.push(spearman(hh, ss)); xCI.push(spearman(hh, xx)); dCI.push(spearman(hh, ss) - spearman(hh, xx))
  }
  sCI.sort((a, b) => a - b); xCI.sort((a, b) => a - b); dCI.sort((a, b) => a - b)
  metrics[d] = {
    humanMean: round(mean(H), 2), systemOneMean: round(mean(S), 2), xfyunMean: round(mean(X), 1),
    systemOne: { spearman: round(spearman(H, S)), pearson: round(pearson(H, S)), spearmanCI: [round(sCI[750], 2), round(sCI[29250], 2)] },
    xfyun: { spearman: round(spearman(H, X)), pearson: round(pearson(H, X)), spearmanCI: [round(xCI[750], 2), round(xCI[29250], 2)] },
    diffSpearman: { value: round(spearman(H, S) - spearman(H, X)), ci: [round(dCI[750], 2), round(dCI[29250], 2)], pLe0: round(dCI.filter((v) => v <= 0).length / B, 2) },
  }
}
const intercorr = (side) => Object.fromEntries(dims.map((a) => [a, Object.fromEntries(dims.map((b) => [b, round(spearman(cols(side, a), cols(side, b)))]))]))
const aggregate = (side) => rows.map((r) => mean(dims.map((d) => r[side][d])))
const soAgg = aggregate('systemOne'), xfAgg = aggregate('xfyun'), hAgg = aggregate('human')

const analysis = {
  generatedAt: new Date().toISOString(),
  n: rows.length,
  rater: rating.rater,
  source: { systemOne: 'system-one-v2-runs.json (rubric-v2, same-dimension means over 3 runs)', xfyun: 'manifest.xfyunParts (standard / accuracy / fluency)' },
  metrics,
  intercorr: { human: intercorr('human'), systemOne: intercorr('systemOne'), xfyun: intercorr('xfyun') },
  meanOfThreeDims: { systemOneSpearman: round(spearman(hAgg, soAgg)), xfyunSpearman: round(spearman(hAgg, xfAgg)) },
  retest: Object.fromEntries(dims.map((d) => [d, { meanRange: round(mean(rows.map((r) => r.ranges[d])), 2), maxRange: round(Math.max(...rows.map((r) => r.ranges[d])), 2) }])),
  rows,
}
writeFileSync(join(dir, 'analysis-dims.json'), JSON.stringify(analysis, null, 2))

for (const d of dims) {
  const m = metrics[d]
  console.log(`${d}: human ${m.humanMean} | SO ${m.systemOneMean} | XF ${m.xfyunMean}`)
  console.log(`  SO rho=${m.systemOne.spearman} CI ${m.systemOne.spearmanCI.join('–')} | XF rho=${m.xfyun.spearman} CI ${m.xfyun.spearmanCI.join('–')}`)
  console.log(`  diff=${m.diffSpearman.value} CI ${m.diffSpearman.ci.join('–')} p≤0=${m.diffSpearman.pLe0}`)
}
console.log('human intercorr', JSON.stringify(intercorr('human')))
console.log('SO intercorr', JSON.stringify(intercorr('systemOne')))
console.log('mean of 3 dims: SO', analysis.meanOfThreeDims.systemOneSpearman, 'XF', analysis.meanOfThreeDims.xfyunSpearman)
console.log('wrote analysis-dims.json')
