#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_DIR = process.env.JUPIN_ENV_DIR || join(SKILL_ROOT, 'env')
const MODES = ['local', 'dev', 'prod']
const USAGE = `用法：
  scripts/weights.sh <local|dev|prod> list [--scope global|daily] [--date YYYY-MM-DD] [--article <articleId>]
  scripts/weights.sh <local|dev|prod> get <global|daily> <YYYY-MM-DD|-> <articleId>
  scripts/weights.sh <local|dev|prod> set <global|daily> <YYYY-MM-DD|-> <articleId> <boost>
  scripts/weights.sh <local|dev|prod> delete <global|daily> <YYYY-MM-DD|-> <articleId>

说明：
  - global 的日期位写 -；daily 的日期是北京时间 YYYY-MM-DD。
  - set 是新增或更新（同一 scope + date + articleId 覆盖 boost）。
  - boost 必须是大于 0 的数字。
`

function fail(message, code = 1) {
  console.error(message)
  process.exit(code)
}

function showUsage(code = 0) {
  const out = code === 0 ? console.log : console.error
  out(USAGE.trimEnd())
  process.exit(code)
}

function parseEnvFile(path) {
  const out = {}
  if (!existsSync(path)) return out
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (!m) continue
    let value = m[2].replace(/\s+#.*$/, '').trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    out[m[1]] = value
  }
  return out
}

function loadRuntime(mode) {
  const vars = {
    ...parseEnvFile(join(ENV_DIR, '.env')),
    ...parseEnvFile(join(ENV_DIR, `.env.${mode}`)),
  }
  const get = (key) => process.env[key] ?? vars[key] ?? ''
  const base = (
    get('ADMIN_API_URL') ||
    (mode === 'local' ? `http://127.0.0.1:${get('API_PORT') || '8899'}` : '')
  ).replace(/\/+$/, '')
  const token = get('ADMIN_TOKEN')
  if (!base) fail(`❌ .env.${mode} 缺少 ADMIN_API_URL（管理接口地址）`)
  if (!token) fail(`❌ .env.${mode} 缺少 ADMIN_TOKEN（管理接口口令）`)
  return { base, token }
}

function isValidDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const at = new Date(day + 'T00:00:00Z')
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day
}

function parseKey(scope, rawDate, articleId) {
  const id = String(articleId ?? '').trim()
  if (!id) fail('❌ articleId 不能为空')
  if (scope === 'global') {
    if (rawDate !== '-' && rawDate !== 'global' && rawDate !== '') {
      fail('❌ global 配置的日期位写 -')
    }
    return { scope, date: null, articleId: id }
  }
  if (scope === 'daily') {
    if (!isValidDay(String(rawDate ?? ''))) {
      fail('❌ daily 配置的日期必须是合法 YYYY-MM-DD（北京时间）')
    }
    return { scope, date: rawDate, articleId: id }
  }
  fail('❌ scope 只能是 global 或 daily')
}

function parseListOptions(args) {
  const query = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--scope' || arg === '--date' || arg === '--article') {
      const value = args[++i]
      if (value === undefined) fail(`❌ ${arg} 缺少值`)
      if (arg === '--scope') {
        if (value !== 'global' && value !== 'daily') fail('❌ --scope 只能是 global 或 daily')
        query.scope = value
      } else if (arg === '--date') {
        if (!isValidDay(value)) fail('❌ --date 必须是合法 YYYY-MM-DD（北京时间）')
        query.date = value
      } else {
        query.articleId = value
      }
    } else {
      fail(`❌ 不认识的参数：${arg}`)
    }
  }
  if (query.scope === 'global' && query.date) fail('❌ global 查询不能带 --date')
  return query
}

async function adminRequest(mode, method, path, { query, body } = {}) {
  const { base, token } = loadRuntime(mode)
  const url = new URL(base + path)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  let res
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    })
  } catch (err) {
    fail(`❌ 请求 ${mode} 的推荐权重接口失败：${err?.message || err}`)
  }
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* 非 JSON 响应：下面按状态码报 */
  }
  if (!res.ok || !json || json.ok !== true) {
    fail(`❌ ${mode} 返回失败（HTTP ${res.status}）：${json?.error || text.slice(0, 200)}`)
  }
  return json.data
}

function printTable(items) {
  if (!items.length) {
    console.log('暂无推荐权重配置')
    return
  }
  const headers = ['作用域', '日期', '句子 ID', '权重', '更新时间']
  const rows = items.map((item) => [
    item.scope,
    item.date || '-',
    item.articleId,
    String(item.boost),
    item.updatedAt || '-',
  ])
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)))
  const line = (cells) => '| ' + cells.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |'
  console.log(line(headers))
  console.log('|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|')
  for (const row of rows) console.log(line(row))
}

function printEntry(row) {
  console.log(`作用域：${row.scope}`)
  console.log(`日期：${row.date || '-'}`)
  console.log(`句子 ID：${row.articleId}`)
  console.log(`权重：${row.boost}`)
  console.log(`创建时间：${row.createdAt}`)
  console.log(`更新时间：${row.updatedAt}`)
}

const argv = process.argv.slice(2)
if (argv.length === 0 || argv[0] === '-h' || argv[0] === '--help') showUsage(0)
const [mode, action, ...rest] = argv
if (!MODES.includes(mode)) fail(`❌ 未知环境：${mode}（可用：${MODES.join(' / ')}）`, 2)
if (!action || action === '-h' || action === '--help') showUsage(0)

if (action === 'list') {
  const query = parseListOptions(rest)
  const data = await adminRequest(mode, 'GET', '/api/admin/playlist-weights', { query })
  printTable(data.items ?? [])
} else if (action === 'get') {
  if (rest.length !== 3) fail('❌ get 需要 <scope> <date|-> <articleId>', 2)
  const key = parseKey(rest[0], rest[1], rest[2])
  const data = await adminRequest(mode, 'GET', '/api/admin/playlist-weights', {
    query: {
      scope: key.scope,
      ...(key.date ? { date: key.date } : {}),
      articleId: key.articleId,
    },
  })
  const row = (data.items ?? []).find(
    (item) =>
      item.scope === key.scope &&
      (item.date ?? null) === key.date &&
      item.articleId === key.articleId,
  )
  if (!row) fail(`❌ 未找到配置：${key.scope} ${key.date || '-'} ${key.articleId}`)
  printEntry(row)
} else if (action === 'set') {
  if (rest.length !== 4) fail('❌ set 需要 <scope> <date|-> <articleId> <boost>', 2)
  const key = parseKey(rest[0], rest[1], rest[2])
  const boost = Number(rest[3])
  if (!Number.isFinite(boost) || boost <= 0) fail('❌ boost 必须是大于 0 的数字')
  const row = await adminRequest(mode, 'PUT', '/api/admin/playlist-weights', {
    body: { ...key, boost },
  })
  console.log(`✓ 已设置 ${row.scope} ${row.date || '-'} ${row.articleId} 权重 = ${row.boost}`)
} else if (action === 'delete') {
  if (rest.length !== 3) fail('❌ delete 需要 <scope> <date|-> <articleId>', 2)
  const key = parseKey(rest[0], rest[1], rest[2])
  const data = await adminRequest(mode, 'DELETE', '/api/admin/playlist-weights', {
    query: {
      scope: key.scope,
      ...(key.date ? { date: key.date } : {}),
      articleId: key.articleId,
    },
  })
  if (!data.deleted) fail(`❌ 未找到要删除的配置：${key.scope} ${key.date || '-'} ${key.articleId}`)
  console.log(`✓ 已删除 ${key.scope} ${key.date || '-'} ${key.articleId}`)
} else {
  fail(`❌ 未知操作：${action}（可用：list / get / set / delete）`, 2)
}
