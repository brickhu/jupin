#!/usr/bin/env node
/**
 * 把已上线金句的公开句页推送到微信搜一搜「内容接入」。
 *
 * 接口：POST /api/admin/wx-search/sync（服务端用 WX_APPID/WX_SECRET 换 access_token 后调
 * 官方 search.submitPages；本地工具不直接拿小程序密钥）。
 *
 * 用法（默认只报告、不推送）：
 *
 *   node tools/push-wx-search.mjs --env prod
 *   node tools/push-wx-search.mjs --env prod --mode test --apply
 *   node tools/push-wx-search.mjs --env prod --mode live --apply
 *   node tools/push-wx-search.mjs --env prod --mode live --ids id1,id2 --apply
 *
 * 说明：
 *   · `--mode test` 对应 `wxsearch_testcpdata`，只进微信数据审核环境，不会出现在搜索结果；
 *   · `--mode live` 对应 `wxsearch_cpdata`，必须先通过内容接入审核；
 *   · 未获资格 / 审核未通过时微信返回 108003，工具会原样显示服务端的可读提示；
 *   · 官方准入（类目、月均 DAU ≥ 5000、上架 > 30 天等）只能在微信后台满足，代码无法绕过；
 *   · 开通流程要求提交 300 条测试数据 —— 当前已上线句数不足时会提醒。
 */
import { loadEnv } from './env.mjs'

const argv = process.argv.slice(2)
const argValue = (flag) => {
  const i = argv.indexOf(flag)
  if (i >= 0) return argv[i + 1]
  const prefix = flag + '='
  return argv.find((a) => a.startsWith(prefix))?.slice(prefix.length)
}

if (argv.includes('--help') || argv.includes('-h')) {
  console.log(`用法：node tools/push-wx-search.mjs [--env local|dev|prod] [--mode test|live] [--apply] [--ids id1,id2] [--limit N]

  默认：--env local、--mode test、不 --apply（只报告，不调用微信）
  --apply  真正推送（会产生微信配额消耗）
  --mode    test=审核数据；live=正式数据（需先审核通过）
  --ids     只推这些 articleId（逗号分隔，最多 1000）
  --limit   最多推多少条已上线句子（1–1000）`)
  process.exit(0)
}

const envName = (argValue('--env') || 'local').replace(/^--env=/, '')
const mode = argValue('--mode') || 'test'
if (mode !== 'test' && mode !== 'live') {
  console.error('❌ --mode 只能是 test 或 live')
  process.exit(2)
}
const apply = argv.includes('--apply')
const rawIds = argValue('--ids')
const ids = rawIds ? rawIds.split(',').map((s) => s.trim()).filter(Boolean) : undefined
if (rawIds && (!ids || ids.length === 0)) {
  console.error('❌ --ids 需要逗号分隔的 articleId')
  process.exit(2)
}
const rawLimit = argValue('--limit')
const limit = rawLimit === undefined ? undefined : Number(rawLimit)
if (rawLimit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 1000)) {
  console.error('❌ --limit 必须是 1–1000 的整数')
  process.exit(2)
}

const cfg = loadEnv(envName)
/** ⚠️ 真实进程变量优先（loadEnv 已遵守同一优先级；这里不能只读文件返回值，否则覆盖不了） */
const base = (process.env.ADMIN_API_URL || cfg.ADMIN_API_URL || 'http://127.0.0.1:8899').replace(/\/+$/, '')
const token = process.env.ADMIN_TOKEN || cfg.ADMIN_TOKEN || ''
if (!token) {
  console.error(`❌ 缺少 ADMIN_TOKEN（在 .env.${envName} 或 .env 里配）`)
  process.exit(1)
}

console.log(
  `[wx-search] 目标 ${base} · 环境 ${envName} · ${apply ? '推送' : '只报告（dry-run）'} · 数据 ${mode === 'live' ? '正式（wxsearch_cpdata）' : '审核（wxsearch_testcpdata）'}`,
)

const res = await fetch(base + '/api/admin/wx-search/sync', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + token,
    'content-type': 'application/json',
  },
  body: JSON.stringify({
    mode,
    apply,
    ...(ids ? { ids } : {}),
    ...(limit !== undefined ? { limit } : {}),
  }),
})

const body = await res.json().catch(() => ({}))
if (!res.ok || !body.ok) {
  console.error('❌ 推送失败：' + (body.error || `HTTP ${res.status}`))
  if (res.status === 404) {
    console.error('   （确认目标环境已部署包含 /api/admin/wx-search/sync 的服务端版本）')
  }
  process.exit(1)
}

const data = body.data || {}
console.log(
  `[wx-search] 已上线句页 ${data.total ?? 0} 条 · ${data.applied ? `已推 ${data.pushed ?? 0} 条（${data.batches ?? 0} 批，每批最多 ${data.batchSize ?? 100} 条）` : '未推送；加 --apply 才真正提交'}`,
)
if (mode === 'test' && (data.total ?? 0) < 300) {
  console.warn(
    `⚠️ 微信内容接入开通流程要求提交 300 条测试数据；当前符合公开条件的仅 ${data.total ?? 0} 条。请先在句库补足，并确认已提交内容接入申请。`,
  )
}
if (apply && mode === 'live') {
  console.log('ℹ️ 正式数据需微信审核通过后才可被搜索；推送后请在内容接入后台查看审核 / 收录状态。')
}
