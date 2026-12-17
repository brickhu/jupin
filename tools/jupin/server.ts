/**
 * ⭐ jupin skill 的「草稿确认 / 推送」页面服务。
 *
 * 和句库管理台（tools/admin）分开：这里不登录、不做句库列表；
 * 只读写本机 content/pending 的草稿，并在用户确认后把草稿推送到所选环境。
 *
 *   pnpm -s jupin review --port 0       # skill 每次运行时起一次，退出即停
 *   pnpm -s jupin review --host 0.0.0.0 # 同网段的人免登录打开（无鉴权，谨慎）
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_LANG, profileOf } from '../../packages/shared/src/lang'
import { CEFR_LEVELS, normalizeLevel } from '../../packages/shared/src/level'
import { voiceOf } from '../../packages/shared/src/voices'
import { TAG_VOCABULARY, filterKnownTags, normalizeTags, unknownTagsOf } from '../../packages/shared/src/tags'
import { normalizeTips } from '../../packages/shared/src/types/content'
import type { ArticleLevel, ArticleWordItem, ArticleWordStress, StudyTip } from '../../packages/shared/src/types/content'
import { INSTRUCTION_MAX, instructionProblem, normalizeInstruction } from '../../packages/shared/src/instruction'
import { articleIdOf } from '../../packages/shared/src/article-id'
import { plainWordsOf } from '../../packages/shared/src/tokenize'
import { MODES, ROOT, envFileOf, parseEnvFile, loadEnv } from '../env.mjs'
import { gradeArticles } from '../pipeline/src/lib/article-meta'
import { buildWordInfo } from '../pipeline/src/lib/word-info'
import { produceStandardAudio } from '../pipeline/src/lib/audio-assets'
import { generateCoverArt } from '../pipeline/src/lib/cover-art'
import { timingItemsOf } from '../pipeline/src/lib/word-timing'
import { createPendingStore, type PendingRecord } from '../pipeline/src/lib/pending-store'

loadEnv('local')

const HERE = fileURLToPath(new URL('.', import.meta.url))
const WEB_DIR = join(HERE, 'web')
const pendingStore = createPendingStore()
type Mode = (typeof MODES)[number]

const args = process.argv.slice(2)
const PORT = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 4984
// 默认对同网段开放（用户要「大家免登录打开」）；只想本机看就传 --host 127.0.0.1。
const HOST = args.includes('--host') ? String(args[args.indexOf('--host') + 1] ?? '') : (process.env.JUPIN_REVIEW_HOST || '0.0.0.0')

interface AdminApiResult { ok: boolean; error?: string }

function varsOf(mode: Mode): Record<string, string> {
  return { ...parseEnvFile(resolve(ROOT, '.env')), ...parseEnvFile(envFileOf(mode)) }
}

function serverUrlOf(mode: Mode): string | null {
  const vars = varsOf(mode)
  /**
   * ⭐ **一个名字，三个环境各写各的值**：`ADMIN_API_URL`。
   *
   * ⚠️⚠️ 这里原来有**三个名字**（`ADMIN_SERVER_URL` / `ADMIN_DEV_URL` / `ADMIN_PROD_URL`）——
   *    那是没必要的复杂：环境已经由 `.env.<mode>` 这个**文件**区分了，
   *    同一个概念就不该再按环境各起一个键名（用户 2026-09 指出）。
   *    三个名字的代价是真实的：加一个环境就要多一个键名，而"忘了配哪个"
   *    会表现成"这个环境连不上"，排查时先要去读代码才知道该配什么。
   *
   * ⚠️ 兜底只留给 local（`127.0.0.1:<API_PORT>`，本机固定）：
   *    dev/prod 的地址**必须显式配** —— 猜一个地址比报错更危险
   *    （连到别的环境上去改内容，是这里最坏的失败方式）。
   */
  if (mode === 'local' && !vars.ADMIN_API_URL) {
    return 'http://127.0.0.1:' + (vars.API_PORT ?? '8899')
  }
  return vars.ADMIN_API_URL ?? null
}

async function adminApi(
  mode: Mode,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  apiPath: string,
  body?: unknown,
): Promise<AdminApiResult> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL（管理台去哪找服务端）')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN —— 与云上那个值要一致')

  const res = await fetch(base + apiPath, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const text = await res.text()
  let json: { ok?: boolean; error?: string } = {}
  try {
    json = JSON.parse(text) as { ok?: boolean; error?: string }
  } catch {
    /* 非 JSON（比如网关的 502 页面）—— 下面按状态码报 */
  }
  if (res.ok && json.ok) return { ok: true }
  return { ok: false, error: json.error ?? 'HTTP ' + res.status + '：' + text.slice(0, 200) }
}

async function fetchArticle(mode: Mode, id: string): Promise<Record<string, unknown> | null> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN')
  const res = await fetch(base + '/api/admin/articles/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + token },
  })
  if (res.status === 404) return null
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; data?: Record<string, unknown> }
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'HTTP ' + res.status + '（读句子失败）')
  return json.data ?? null
}

async function upsertArticle(
  mode: Mode,
  input: {
    id: string
    text: string
    translation: string
    /** ⭐ 语言（只在新建时生效；服务端拒绝改已存在行的 lang） */
    lang?: string
    /** ⭐ 难度标签（A1..C2）；null = 还没评过级 */
    difficulty: ArticleLevel | null
    challenge: string
    tips: StudyTip[]
    tags: string[]
    /** ⭐ 念法指令（只喂 TTS）；不传 = 保持库里现状 */
    instruction?: string | null
    /** 不传 = 保持库里现状（与旧实现同语义） */
    publish?: boolean
    words?: ArticleWordItem[]
    links?: string[]
  },
): Promise<boolean> {
  // ⚠️ 发布状态要"以服务端那一行为准"，所以这里**读一次**（走接口，不连库）
  const cur = await fetchArticle(mode, input.id)
  const publish = input.publish === undefined ? Boolean(cur?.isActive) : input.publish

  const res = await adminApi(mode, 'PUT', '/api/admin/articles/' + input.id, {
    text: input.text,
    translation: input.translation,
    ...(input.lang ? { lang: input.lang } : {}),
    difficulty: input.difficulty,
    challenge: input.challenge,
    tips: input.tips,
    tags: input.tags,
    ...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
    ...(input.words ? { words: input.words, links: input.links ?? [] } : {}),
    // ⚠️ 库里没有这一行时，服务端会按这个值建行；没有它服务端默认建**草稿**
    isActive: publish,
  })
  if (!res.ok) throw new Error('写入服务端失败：' + res.error)
  return publish
}

async function adminApiUploadAudio(
  mode: Mode,
  id: string,
  bytes: Uint8Array,
  voice: string,
): Promise<AdminApiResult> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN')

  const form = new FormData()
  // ⚠️ 不写 `BlobPart` 这种 DOM 类型（这个 tsconfig 里没有 DOM lib）：
  //    直接喂 Uint8Array 即可，Node 的 Blob 接受它
  const accent = voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us'
  form.append('file', new Blob([bytes], { type: 'audio/mpeg' }), id + (accent === 'uk' ? '.uk' : '') + '.mp3')
  // ⭐ 音色（TTS 引擎音色 id）：服务端按它把这条音频记进 `audios`
  form.append('voice', voice)
  const res = await fetch(base + '/api/admin/articles/' + id + '/audio', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form,
  })
  const text = await res.text()
  let json: { ok?: boolean; error?: string } = {}
  try {
    json = JSON.parse(text) as { ok?: boolean; error?: string }
  } catch {
    /* 非 JSON */
  }
  if (res.ok && json.ok) return { ok: true }
  return { ok: false, error: json.error ?? 'HTTP ' + res.status + '：' + text.slice(0, 200) }
}

async function adminApiUploadTiming(
  mode: Mode,
  id: string,
  voice: string,
  items: Array<{ startMs: number; endMs: number }>,
): Promise<AdminApiResult> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN')

  const res = await fetch(base + '/api/admin/articles/' + id + '/timing', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ voice, items }),
  })
  const text = await res.text()
  let json: { ok?: boolean; error?: string } = {}
  try {
    json = JSON.parse(text) as { ok?: boolean; error?: string }
  } catch {
    /* 非 JSON */
  }
  if (res.ok && json.ok) return { ok: true }
  return { ok: false, error: json.error ?? 'HTTP ' + res.status + '：' + text.slice(0, 200) }
}

async function adminApiUploadPendingCover(
  mode: Mode,
  rec: PendingRecord,
): Promise<AdminApiResult> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN')

  const fullPath = pendingStore.assetPath(rec.id, rec.cover.fullFile)
  const thumbPath = pendingStore.assetPath(rec.id, rec.cover.thumbFile)
  if (!fullPath || !thumbPath || !existsSync(fullPath) || !existsSync(thumbPath)) {
    return { ok: false, error: '待发布的封面文件缺失（' + rec.id + '）' }
  }
  const form = new FormData()
  form.set('full', new Blob([new Uint8Array(await readFile(fullPath))], { type: 'image/jpeg' }), 'full.jpg')
  form.set('thumb', new Blob([new Uint8Array(await readFile(thumbPath))], { type: 'image/jpeg' }), 'thumb.jpg')
  form.set('meta', JSON.stringify(rec.cover.meta))
  const res = await fetch(base + '/api/admin/articles/' + rec.id + '/cover', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form,
  })
  const text = await res.text()
  let json: { ok?: boolean; error?: string } = {}
  try {
    json = JSON.parse(text) as { ok?: boolean; error?: string }
  } catch {
    /* 非 JSON（如网关 502 页面）——下面按状态码报 */
  }
  if (res.ok && json.ok) return { ok: true }
  return { ok: false, error: json.error ?? 'HTTP ' + res.status + '：' + text.slice(0, 200) }
}

async function publishPendingToEnv(mode: Mode, rec: PendingRecord): Promise<void> {
  const current = await fetchArticle(mode, rec.id)
  if (current && String(current.text ?? '') !== rec.text) {
    throw new Error('id 冲突：这个环境的 ' + rec.id + ' 已有另一段正文，拒绝覆盖')
  }
  /** 重新勾选已上线的环境 = 用当前草稿快照覆盖更新（不是跳过） */
  const wasActive = current && current.isActive === true

  const input = {
    id: rec.id,
    text: rec.text,
    translation: rec.translation,
    lang: rec.lang,
    difficulty: rec.difficulty,
    challenge: rec.challenge,
    tips: rec.tips,
    tags: rec.tags,
    instruction: rec.instruction,
    words: rec.words,
    links: rec.links,
  }
  // 新行 / 草稿：先建草稿，资产失败也不会露出半成品；已上线的行保持上线，最后统一写字段
  if (!wasActive) await upsertArticle(mode, { ...input, publish: false })

  for (const a of rec.audios) {
    const path = pendingStore.assetPath(rec.id, a.file)
    if (!path || !existsSync(path)) throw new Error('待发布音频缺失：' + a.file)
    const up = await adminApiUploadAudio(mode, rec.id, await readFile(path), a.voice)
    if (!up.ok) {
      throw new Error('上传音频失败（' + (voiceOf(a.voice)?.label ?? a.voice) + '）：' + (up.error ?? '未知原因'))
    }
    const tp = await adminApiUploadTiming(mode, rec.id, a.voice, a.timing)
    if (!tp.ok) {
      throw new Error('写入时间戳失败（' + (voiceOf(a.voice)?.label ?? a.voice) + '）：' + (tp.error ?? '未知原因'))
    }
  }

  const cover = await adminApiUploadPendingCover(mode, rec)
  if (!cover.ok) throw new Error('上传封面失败：' + (cover.error ?? '未知原因'))

  await upsertArticle(mode, { ...input, publish: true })
  await pendingStore.markPublished(rec.id, mode)
}

async function rebuildPendingAudio(rec: PendingRecord): Promise<void> {
  const made: Array<{
    voice: string
    accent: 'us' | 'uk'
    file: string
    durationMs: number
    timing: Array<{ startMs: number; endMs: number }>
    audioPath: string
  }> = []
  for (const voice of profileOf(DEFAULT_LANG).voices) {
    const accent = voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us'
    const prod = await produceStandardAudio(rec.id, rec.text, {
      force: true,
      instruction: rec.instruction,
      accent,
    })
    const timing = timingItemsOf(rec.text, prod.alignment)
    if (!timing) {
      throw new Error('新音频的对齐段数 ' + prod.alignment.segments.length + ' 与正文词数对不上（未保存）')
    }
    made.push({
      voice,
      accent,
      file: accent + '.mp3',
      durationMs: Math.round(prod.alignment.audioDuration * 1000),
      timing,
      audioPath: prod.audioPath,
    })
  }
  const base = pendingStore.assetPath(rec.id, 'us.mp3')
  if (!base) throw new Error('非法的待发布 id')
  await mkdir(dirname(base), { recursive: true })
  for (const m of made) {
    const dest = pendingStore.assetPath(rec.id, m.file)
    if (!dest) throw new Error('非法的待发布音频文件名：' + m.file)
    await copyFile(m.audioPath, dest)
  }
  rec.audios = made.map((m) => ({
    voice: m.voice,
    accent: m.accent,
    file: m.file,
    durationMs: m.durationMs,
    timing: m.timing,
  }))
}

async function savePendingCover(
  rec: PendingRecord,
  full: Uint8Array,
  thumb: Uint8Array,
  meta: PendingRecord['cover']['meta'],
): Promise<void> {
  const fullDest = pendingStore.assetPath(rec.id, 'cover.jpg')
  const thumbDest = pendingStore.assetPath(rec.id, 'cover.thumb.jpg')
  if (!fullDest || !thumbDest) throw new Error('非法的待发布封面文件名')
  await writeFile(fullDest, full)
  await writeFile(thumbDest, thumb)
  rec.cover = { fullFile: 'cover.jpg', thumbFile: 'cover.thumb.jpg', meta }
  await pendingStore.save(rec)
}

function validateWordTable(
  text: string,
  raw: unknown,
  rawLinks: unknown,
): { words?: ArticleWordItem[]; links?: string[]; error?: string } {
  if (!Array.isArray(raw)) return { error: 'words 必须是数组' }
  const tokens = plainWordsOf(text)
  if (raw.length !== tokens.length) {
    return { error: 'words 有 ' + raw.length + ' 条，正文是 ' + tokens.length + ' 个词 —— 对不上' }
  }
  const out: ArticleWordItem[] = []
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i] as Partial<ArticleWordItem> | undefined
    const at = '第 ' + (i + 1) + ' 个词'
    if (!w || typeof w !== 'object') return { error: at + '不是对象' }
    if (String(w.text ?? '') !== tokens[i]) {
      return {
        error: at + '是「' + String(w.text ?? '') + '」，正文里是「' + tokens[i] + '」—— 顺序或内容对不上',
      }
    }
    const syllables = Array.isArray(w.syllables) ? w.syllables.map((s) => String(s)).filter(Boolean) : null
    if (!syllables || syllables.length === 0) return { error: at + '（' + tokens[i] + '）缺少 syllables' }
    // ⭐ 核心不变量：分拍拼回来必须一字不差（含标点）
    if (syllables.join('') !== tokens[i]) {
      return { error: at + '（' + tokens[i] + '）的音节拼回来是「' + syllables.join('') + '」—— 对不上' }
    }
    const stress = Number(w.stress)
    if (stress !== 1 && stress !== 0 && stress !== -1) {
      return { error: at + ' 的句重音必须是 -1（弱读）/ 0（普通）/ 1（重读）' }
    }
    out.push({
      text: tokens[i]!,
      stress: stress as ArticleWordStress,
      syllables,
      ipa: String(w.ipa ?? '').trim(),
      meaning: String(w.meaning ?? '').trim(),
      tip: String(w.tip ?? '').trim(),
    })
  }
  // ⚠️ links 与词界一一对应；调用方不传时会把正文里那份传进来（词数没变，边界还是那些）
  const links: string[] = []
  if (Array.isArray(rawLinks)) {
    if (rawLinks.length !== out.length - 1) {
      return { error: 'links 有 ' + rawLinks.length + ' 条，应当是 ' + (out.length - 1) + ' 条（词界数）' }
    }
    for (const l of rawLinks) links.push(String(l))
  }
  return { words: out, links }
}

const LABELS: Record<Mode, string> = { local: '本机 Docker', dev: '云托管 dev', prod: '云托管 prod' }
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg',
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const isText = typeof body === 'string'
  res.writeHead(status, {
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(isText ? body : JSON.stringify(body))
}
function ok(res: ServerResponse, data: unknown): void { send(res, 200, { ok: true, data }) }
function fail(res: ServerResponse, err: unknown, status = 400): void {
  send(res, status, { ok: false, error: err instanceof Error ? err.message : String(err) })
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.from(c))
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  try { return JSON.parse(raw) as Record<string, unknown> } catch { throw new Error('请求体不是 JSON') }
}
async function serveFile(_req: IncomingMessage, res: ServerResponse, abs: string): Promise<void> {
  const buf = await readFile(abs)
  res.writeHead(200, {
    'Content-Type': MIME[extname(abs)] ?? 'application/octet-stream',
    'Content-Length': String(buf.length),
    'Cache-Control': 'no-store',
  })
  res.end(buf)
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const path = url.pathname

  if (!path.startsWith('/api/')) {
    const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
    const abs = resolve(WEB_DIR, rel)
    if (abs !== WEB_DIR && !abs.startsWith(WEB_DIR + sep)) return send(res, 403, 'forbidden')
    if (existsSync(abs)) return serveFile(req, res, abs)
    return send(res, 404, 'not found')
  }

  if (path === '/api/envs') {
    const list = MODES.map((mode) => ({
      mode,
      label: LABELS[mode],
      reachable: Boolean(serverUrlOf(mode) && varsOf(mode).ADMIN_TOKEN),
      note: serverUrlOf(mode) && varsOf(mode).ADMIN_TOKEN ? '' : '没有配置 ADMIN_API_URL / ADMIN_TOKEN',
    }))
    return ok(res, { list })
  }

  // ⭐ skill 的临时确认页：用户点「完成/取消」→ 页面自己关掉这个临时服务，不留常驻进程
  if (path === '/api/review/finish' && req.method === 'POST') {
    ok(res, { closing: true })
    setTimeout(() => finishReview(), 50)
    return
  }

  // 同源图片代理：浏览器 canvas 换封面需要同源图（否则会污染 canvas）
  if (path === '/api/cover/proxy' && req.method === 'GET') {
    const raw = url.searchParams.get('url') || ''
    let target: URL
    try { target = new URL(raw) } catch { return fail(res, '图片 URL 不合法') }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return fail(res, '只支持 http/https 图片')
    try {
      const upstream = await fetch(target.toString(), { redirect: 'follow' })
      if (!upstream.ok) return fail(res, '图片拉取失败 HTTP ' + upstream.status, 502)
      const type = upstream.headers.get('content-type') || ''
      if (!type.startsWith('image/')) return fail(res, '这个 URL 不是图片（' + type + '）', 415)
      const buf = Buffer.from(await upstream.arrayBuffer())
      if (buf.byteLength === 0) return fail(res, '图片是空的', 502)
      if (buf.byteLength > 15 * 1024 * 1024) return fail(res, '图片太大（>15MB）', 413)
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(buf.byteLength), 'Cache-Control': 'no-store' })
      res.end(buf)
      return
    } catch (err) {
      return fail(res, '图片拉取失败：' + (err as Error).message, 502)
    }
  }

  // ---- 待发布（jupin skill 产出；发布由用户在这里显式选环境）----
  if (path === '/api/pending' && req.method === 'GET') {
    return ok(res, {
      items: await pendingStore.list(),
      /** 待发布页的编辑表单与句库共用同一套词表 / 难度刻度（不另抄一份） */
      levelLabels: CEFR_LEVELS,
      tagsVocabulary: TAG_VOCABULARY,
      instructionMax: INSTRUCTION_MAX,
    })
  }

  const pendingOne = /^\/api\/pending\/([0-9a-f]{16})$/.exec(path)
  /**
   * ⭐ 只改「不依赖重新生成音频」的文本字段。
   * ⚠️ 正文 / 词表 / 音频 / 封面是同一份生成快照，不从这里改：
   *    改正文会换 id（另一条），改 instruction 得重生成标准音 —— 那是另一条路。
   */
  if (pendingOne && req.method === 'PUT') {
    const id = pendingOne[1]!
    const rec = await pendingStore.get(id)
    if (!rec) return fail(res, '待发布项不存在', 404)
    const b = await body(req)
    const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k)
    const oldText = rec.text
    const oldInstruction = rec.instruction

    if (has('text')) {
      const v = String(b.text ?? '').trim()
      if (!v) return fail(res, '正文不能为空')
      rec.text = v
      rec.id = articleIdOf(v)
    }
    if (has('instruction')) {
      const why = instructionProblem(b.instruction)
      if (why) return fail(res, why, 400)
      rec.instruction = normalizeInstruction(b.instruction)
    }

    if (has('translation')) {
      const v = String(b.translation ?? '').trim()
      if (!v) return fail(res, '译文不能为空')
      rec.translation = v
    }
    if (has('difficulty')) {
      const v = normalizeLevel(b.difficulty)
      if (v === null) return fail(res, '难度必须是 A1 / A2 / B1 / B2 / C1 / C2 之一')
      rec.difficulty = v
    }
    if (has('tags')) {
      const raw = normalizeTags(Array.isArray(b.tags) ? b.tags : [])
      const unknown = unknownTagsOf(raw)
      if (unknown.length > 0) return fail(res, '标签不在词表内：' + unknown.join(' / '))
      const tags = filterKnownTags(raw)
      if (tags.length === 0) return fail(res, '至少保留 1 个共鸣标签')
      rec.tags = tags
    }
    if (has('challenge')) {
      const v = String(b.challenge ?? '').trim()
      if (!v) return fail(res, '挑战宣言不能为空')
      rec.challenge = v
    }
    if (has('tips')) {
      rec.tips = normalizeTips(b.tips)
    }

    const textChanged = rec.text !== oldText
    const audioChanged = textChanged || rec.instruction !== oldInstruction
    if (!textChanged && has('words')) {
      const v = validateWordTable(rec.text, b.words, rec.links)
      if (v.error) return fail(res, v.error)
      rec.words = v.words!
    }
    if (textChanged && rec.id !== id) {
      if (await pendingStore.get(rec.id)) return fail(res, '已经有同样正文的待发布项：' + rec.id, 409)
    }
    try {
      if (textChanged) {
        /**
         * 正文变了 = 新 id + 新词表：词表按最终正文重算，LLM 只提供句中释义。
         * 封面试抓新的；抓不到 / 没 key 就沿用旧封面（仍会复制到新 id 目录）。
         */
        const fresh = await gradeArticles(rec.text)
        const info = buildWordInfo({ text: rec.text, meanings: fresh[0]?.meanings ?? [] })
        rec.words = info.words
        rec.links = info.links
        if (rec.id !== id) {
          const base = pendingStore.assetPath(rec.id, 'us.mp3')
          if (!base) return fail(res, '非法的待发布 id')
          await mkdir(dirname(base), { recursive: true })
          for (const key of ['fullFile', 'thumbFile'] as const) {
            const srcPath = pendingStore.assetPath(id, rec.cover[key])
            const dstPath = pendingStore.assetPath(rec.id, rec.cover[key])
            if (srcPath && dstPath && existsSync(srcPath)) await copyFile(srcPath, dstPath)
          }
          rec.publishes = {}
        }
        try {
          const art = await generateCoverArt(
            { text: rec.text, translation: rec.translation, tags: rec.tags },
            { pixabayKey: process.env.PIXABAY_API_KEY, pexelsKey: process.env.PEXELS_API_KEY },
          )
          if (art) {
            const fullDest = pendingStore.assetPath(rec.id, 'cover.jpg')
            const thumbDest = pendingStore.assetPath(rec.id, 'cover.thumb.jpg')
            if (!fullDest || !thumbDest) throw new Error('非法的待发布封面文件名')
            await writeFile(fullDest, art.full)
            await writeFile(thumbDest, art.thumb)
            rec.cover = { fullFile: 'cover.jpg', thumbFile: 'cover.thumb.jpg', meta: art.meta }
          }
        } catch (err) {
          console.warn('[pending] 新正文的封面没抓到，沿用旧封面：' + (err as Error).message)
        }
      }
      if (audioChanged) await rebuildPendingAudio(rec)
      await pendingStore.save(rec)
      if (rec.id !== id) await pendingStore.remove(id)
    } catch (err) {
      return fail(res, '重新生成失败，未保存：' + (err as Error).message, 500)
    }
    return ok(res, { item: rec })
  }

  if (pendingOne && req.method === 'DELETE') {
    const removed = await pendingStore.remove(pendingOne[1]!)
    if (!removed) return fail(res, '待发布项不存在', 404)
    return ok(res, { id: pendingOne[1] })
  }

  const pendingCoverAuto = /^\/api\/pending\/([0-9a-f]{16})\/cover\/auto$/.exec(path)
  if (pendingCoverAuto && req.method === 'POST') {
    const rec = await pendingStore.get(pendingCoverAuto[1]!)
    if (!rec) return fail(res, '待发布项不存在', 404)
    const art = await generateCoverArt(
      { text: rec.text, translation: rec.translation, tags: rec.tags },
      { pixabayKey: process.env.PIXABAY_API_KEY, pexelsKey: process.env.PEXELS_API_KEY },
    )
    if (!art) return fail(res, '没搜到可用的封面图', 502)
    await savePendingCover(rec, art.full, art.thumb, art.meta)
    return ok(res, { item: rec })
  }

  const pendingCover = /^\/api\/pending\/([0-9a-f]{16})\/cover$/.exec(path)
  if (pendingCover && req.method === 'POST') {
    const rec = await pendingStore.get(pendingCover[1]!)
    if (!rec) return fail(res, '待发布项不存在', 404)
    const b = await body(req)
    const full = Buffer.from(String(b.full ?? ''), 'base64')
    const thumb = Buffer.from(String(b.thumb ?? ''), 'base64')
    if (full.length === 0 || thumb.length === 0) return fail(res, '缺少 full / thumb 图片数据')
    const m = b.meta && typeof b.meta === 'object' ? (b.meta as Record<string, unknown>) : {}
    const source = m.source === 'pixabay' || m.source === 'pexels' ? m.source : 'manual'
    const photographer =
      m.photographer && typeof m.photographer === 'object'
        ? (m.photographer as Record<string, unknown>)
        : {}
    const meta: PendingRecord['cover']['meta'] = {
      source,
      width: Number(m.width) > 0 ? Math.round(Number(m.width)) : 1280,
      height: Number(m.height) > 0 ? Math.round(Number(m.height)) : 720,
      color: String(m.color ?? '#111111'),
      alt: String(m.alt ?? '手工封面'),
      pageUrl: String(m.pageUrl ?? ''),
      photographer: { name: String(photographer.name ?? 'Manual'), url: String(photographer.url ?? '') },
      license: String(m.license ?? 'manual'),
      query: String(m.query ?? 'manual'),
    }
    await savePendingCover(rec, full, thumb, meta)
    return ok(res, { item: rec })
  }

  const pendingAsset = /^\/api\/pending\/([0-9a-f]{16})\/(cover\.jpg|cover\.thumb\.jpg|audio\/(?:us|uk)\.mp3)$/.exec(path)
  if (pendingAsset && req.method === 'GET') {
    const id = pendingAsset[1]!
    const rec = await pendingStore.get(id)
    if (!rec) return fail(res, '待发布项不存在', 404)
    let file = ''
    if (pendingAsset[2] === 'cover.jpg') file = rec.cover.fullFile
    else if (pendingAsset[2] === 'cover.thumb.jpg') file = rec.cover.thumbFile
    else {
      const accent = pendingAsset[2] === 'audio/us.mp3' ? 'us' : 'uk'
      const audioRec = rec.audios.find((a) => a.accent === accent)
      if (!audioRec) return fail(res, '这个音色还没有音频', 404)
      file = audioRec.file
    }
    const abs = pendingStore.assetPath(id, file)
    if (!abs || !existsSync(abs)) return fail(res, '待发布文件不存在', 404)
    return serveFile(req, res, abs)
  }

  if (path === '/api/pending/publish' && req.method === 'POST') {
    const b = await body(req)
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))] : []
    const wanted = Array.isArray(b.envs) ? b.envs.map(String) : []
    const modes = [...new Set(wanted)].filter((m): m is Mode => (MODES as readonly string[]).includes(m))
    if (ids.length === 0) return fail(res, '先勾选要发布的句子')
    if (modes.length === 0) return fail(res, '先选择要发布的环境')

    const results: Array<{ id: string; mode: Mode; ok: boolean; error?: string }> = []
    for (const id of ids) {
      for (const mode of modes) {
        const rec = await pendingStore.get(id)
        if (!rec) {
          results.push({ id, mode, ok: false, error: '待发布项不存在' })
          continue
        }
        try {
          await publishPendingToEnv(mode, rec)
          results.push({ id, mode, ok: true })
        } catch (err) {
          results.push({ id, mode, ok: false, error: (err as Error).message })
        }
      }
    }
    return ok(res, { results })
  }


  return send(res, 404, 'not found')
}

let finishReview: () => void = () => {}
const server = createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error('[jupin] ' + (err as Error).message)
    if (!res.headersSent) fail(res, err, 500)
    else res.end()
  })
})
finishReview = () => {
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1000).unref()
}
server.listen(PORT, HOST, () => {
  const bound = server.address()
  const actualPort = bound && typeof bound === 'object' ? bound.port : PORT
  const urls: string[] = []
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const list of Object.values(networkInterfaces())) {
      for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) urls.push('http://' + n.address + ':' + actualPort)
    }
    if (urls.length === 0) urls.push('http://127.0.0.1:' + actualPort)
  } else {
    urls.push('http://' + (HOST.includes(':') ? '[' + HOST + ']' : HOST) + ':' + actualPort)
  }
  console.log('\n⭐ jupin 草稿确认页（免登录）：' + urls.join('  |  '))
  console.log('   免登录；草稿目录：' + pendingStore.dir)
  console.log('   编辑 / 推送完成后，在页面点「完成并关闭」或「取消并关闭」，这个临时服务会自己退出。')
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('   ⚠️ 已对局域网开放且免鉴权；只应在可信网络里使用（只想本机看可加 --host 127.0.0.1）')
})
