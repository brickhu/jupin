#!/usr/bin/env node
/**
 * ⭐ **给已经传过音频的句子补响度包络**（回填，一次性；不花钱）。
 *
 * ## 为什么需要
 * 包络（`articles.timing.levels`）从 2026-12-08 起由服务端在**收到标准音的那一刻**算
 * （`apps/server/src/routes/admin.ts` 的 `/articles/{id}/audio`）。
 * 在那之前管理台新增的句子**根本没人算过** ⇒ 端侧底部渐变光只能"呼吸"，
 * 用户听到的就是「声音在放，光没有跟着声音的响度走」。
 *
 * 这条脚本逐句调 `POST /api/admin/articles/{id}/envelope` —— 服务端**从对象存储
 * 重新解码已有的音频**算一遍。⚠️ 既不重新合成（不花钱），也不依赖本机有没有 mp3。
 *
 * ## 它**不补**逐词时间戳
 * `items` 来自 TTS 的对齐数据，只在合成那一刻存在 —— 已经传过的音频取不回来。
 * 这些句子会保留"按时长等分估算"的逐词高亮；想要真时间戳，在管理台对这一句点
 * 「重新生成标准音」（会真的重新合成，按量计费）。
 *
 * 用法（默认只报告；`--apply` 才真的写）：
 *
 *     node tools/backfill-envelopes.mjs --env dev
 *     node tools/backfill-envelopes.mjs --env dev --apply
 *
 * 环境变量：`ADMIN_TOKEN`、`ADMIN_API_URL`（`tools/env.mjs` 会按 --env 载入 `.env.<env>`）。
 */
import { loadEnv } from './env.mjs'

const args = process.argv.slice(2)
const envArg = args.find((a) => a.startsWith('--env=')) ?? (args.includes('--env') ? args[args.indexOf('--env') + 1] : '')
const envName = (envArg || 'local').replace(/^--env=/, '')
const apply = args.includes('--apply')

const cfg = loadEnv(envName)
const base = (cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error('缺少 ADMIN_TOKEN（在 .env.' + envName + ' 里配）')
  process.exit(1)
}

async function getJson(path) {
  const res = await fetch(base + path)
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path)
  return res.json()
}

async function postEnvelope(id) {
  const res = await fetch(base + '/api/admin/articles/' + id + '/envelope', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(body).slice(0, 160))
  return Number(body.data?.frames ?? 0)
}

const list = (await getJson('/api/articles?limit=100')).data?.items ?? []
console.log(`[envelope] 目标 ${base} · ${list.length} 句 · ${apply ? '写入' : '只报告'}`)

let written = 0
let skipped = 0
let failed = 0
let noItems = 0

for (const card of list) {
  const id = card.articleId
  let detail
  try {
    detail = (await getJson('/api/article/' + encodeURIComponent(id))).data
  } catch (err) {
    failed++
    console.log(`  ✗ ${id} 读详情失败：${err.message}`)
    continue
  }
  const audio = detail?.audio ?? null
  if (!audio) {
    skipped++
    console.log(`  - ${id} 跳过（没有标准音）`)
    continue
  }
  const timing = audio.timing ?? null
  const levels = Array.isArray(timing?.levels) ? timing.levels.length : 0
  const items = Array.isArray(timing?.items) ? timing.items.length : 0
  if (levels > 0) {
    skipped++
    if (items === 0) noItems++
    continue
  }
  if (!apply) {
    console.log(`  · ${id} 缺包络（items ${items}）`)
    written++
    continue
  }
  try {
    const frames = await postEnvelope(id)
    written++
    console.log(`  ✓ ${id} 写入 ${frames} 帧（items ${items}）`)
  } catch (err) {
    failed++
    console.log(`  ✗ ${id} ${err.message}`)
  }
}

console.log(
  `[envelope] 完成：${apply ? '写入' : '待写'} ${written} / 跳过 ${skipped} / 失败 ${failed}` +
    (noItems > 0 ? ` · ⚠️ 其中 ${noItems} 句仍没有逐词时间戳（要真时间戳得在管理台重生成标准音）` : '') +
    (apply ? '' : '（未写入，加 --apply 才写）'),
)
