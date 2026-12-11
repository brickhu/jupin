/**
 * 回填句子难度（CEFR A1..C2）。
 *
 * 用途：管理台内容接口曾漏回传 difficulty，PUT 只改 instruction 时把它清成 null。
 * 本脚本调 LLM 按同一套 CEFR 口径重新定级，然后只 PUT difficulty（服务端合并写入）。
 *
 * 用法：npx tsx tools/backfill-difficulty.ts --env local|dev [--apply]
 */
import { loadEnv, parseEnvFile, envFileOf } from './env.mjs'
import { chatJson } from './pipeline/src/lib/llm'
import { CEFR_LEVELS } from '../packages/shared/src/types/content'

const args = process.argv.slice(2)
const mode = (args[args.indexOf('--env') + 1] || 'local') as 'local' | 'dev'
const apply = args.includes('--apply')
loadEnv('local')
const target = { ...parseEnvFile('.env'), ...parseEnvFile(envFileOf(mode)) } as Record<string, string>
const base = (target.ADMIN_API_URL || (mode === 'local' ? 'http://127.0.0.1:8899' : '')).replace(/\/+$/, '')
const token = target.ADMIN_TOKEN || ''
if (!base || !token) throw new Error(`缺少 ${mode} 的 ADMIN_API_URL / ADMIN_TOKEN`)
const headers = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }

const listRes = await fetch(base + '/api/admin/articles', { headers })
const listBody = (await listRes.json()) as { ok?: boolean; data?: { items?: Array<{ id: string; text: string | null; difficulty: string | null }> } }
if (!listRes.ok || !listBody.ok) throw new Error('拉列表失败：' + JSON.stringify(listBody).slice(0, 300))
const rows = (listBody.data?.items ?? []).filter((r) => r.text && !r.difficulty)
console.log(`[difficulty] ${mode} 缺难度 ${rows.length} 条`)

const SYSTEM =
  '你是英语 CEFR 分级器。只根据句子本身定级，不要改句子、不要输出解释。\n' +
  `等级：${CEFR_LEVELS.join(' / ')}。\n` +
  '判据：词汇难度、句法复杂度（从句/倒装/非谓语）、长度、抽象度；宁可给中间档，不要凭主题猜。\n' +
  '只输出 JSON：{"items":[{"id":"...","difficulty":"A1|A2|B1|B2|C1|C2"}]}。'

let done = 0
for (let i = 0; i < rows.length; i += 10) {
  const batch = rows.slice(i, i + 10)
  const user = JSON.stringify(batch.map((r) => ({ id: r.id, text: r.text })))
  const out = await chatJson<{ items?: Array<{ id: string; difficulty: string }> }>([
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ])
  const got = new Map((out.items ?? []).map((x) => [x.id, x.difficulty]))
  for (const r of batch) {
    const d = got.get(r.id)
    if (!d || !(CEFR_LEVELS as readonly string[]).includes(d)) {
      console.log(`  ⚠️ ${r.id} 没拿到合法难度（${String(d)}），跳过`)
      continue
    }
    console.log(`  ${r.id}  ${d}  ${String(r.text).slice(0, 50)}`)
    if (!apply) continue
    const res = await fetch(base + '/api/admin/articles/' + r.id, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ difficulty: d }),
    })
    if (!res.ok) console.log(`  ✗ 写入失败 ${r.id} HTTP ${res.status}`)
    else done++
  }
}
console.log(`[difficulty] 完成：${apply ? `写入 ${done}` : 'dry-run，未写入'}`)
