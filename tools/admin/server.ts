#!/usr/bin/env node
/**
 * ⭐ 本地 admin 服务 —— 句库管理（127.0.0.1:4983，无构建、纯 node:http）。
 *
 *   pnpm admin              起服务
 *   pnpm admin --port 4983  换端口
 *
 * ⚠️ 为什么是「本地服务」而不是把功能塞进小程序：
 *    这些动作要写仓库里的文件（正文 JSON、标准音）+ 跑 fish/LLM ——
 *    它们天生属于**内容生产**，不属于用户端。
 * ⚠️ 只监听 127.0.0.1：它是操作台，不是给人访问的站点。
 * ⚠️ 多环境（local / dev / prod）只影响**写哪个库**：
 *    内容文件永远写在本机仓库（仓库就是内容的真相），
 *    库只是「这个环境认不认这条句子」的索引。
 *    音频进对象存储是**部署那一步**的事（dev 靠 SEED_ON_START，prod 靠手动 upload）——
 *    本工具不碰桶，免得两个地方各灌一次。
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'


// ⚠️ 只留 probeDatabase（登录页探环境用）；createDb / Db 随连接池一起删了
import { probeDatabase } from '../../apps/server/src/db'
import { mp3DurationMs } from '../../apps/server/src/services/mp3-duration'
import { readStaticFile } from '../../apps/server/src/services/content'
import type { ArticleLevel, ArticleWordItem, ArticleWordStress, StudyTip } from '../../packages/shared/src/types/content'
import { MODES, ROOT, envFileOf, loadEnv, parseEnvFile, writeEnvVar } from '../env.mjs'
// ⚠️ 不再 import db/schema：管理台全程走 HTTP，不直接碰表（见 dbOf 被删的那段说明）
import { syncArticleIndex } from '../../apps/server/src/services/article-index'
import { audioKeyOf } from '../../apps/server/src/services/standard-audio'
import { parseRange } from '../../apps/server/src/lib/http-range'
/**
 * ⚠️ 用 **shared** 里那一份 `articleIdOf`（唯一实现）。
 *    原来这里 import 的是 `tools/pipeline/src/lib/article-id.ts` —— 那个文件属于"待清理"，
 *    而 id 口径**全端只能有一份**（见 packages/shared/src/article-id.ts 的说明）。
 *
 * ⚠️ 这里写**相对路径**而不是 `@jushuo/shared`：admin 的 `package.json` 里没有
 *    （也一直不需要）声明这个依赖，而 `tsx` 在 `tools/admin/` 下找不到 tsconfig 的 `paths`
 *    ⇒ 包名解析在运行时失败（`ERR_MODULE_NOT_FOUND`）。相对路径两边都成立。
 *    类型仍按包名走 tsconfig 的 `paths`（见下面其它 import），两条路都通。
 */
import { articleIdOf } from '../../packages/shared/src/article-id'
import { stripAttribution } from '../../packages/shared/src/paragraphs'
import { produceStandardAudio } from '../pipeline/src/lib/audio-assets'
import { generateCoverArt } from '../pipeline/src/lib/cover-art'
import { timingItemsOf } from '../pipeline/src/lib/word-timing'
import { gradeArticles } from '../pipeline/src/lib/article-meta'
import { buildWordInfo } from '../pipeline/src/lib/word-info'
import type { ArticleCandidate } from '../pipeline/src/lib/article-meta'
import { createPendingStore, type PendingRecord } from '../pipeline/src/lib/pending-store'
import { themeFromHash } from '../../packages/shared/src/theme'
import { ARTICLE_ID_LENGTH } from '../../packages/shared/src/constants'
import { contentPathOf } from '../../packages/shared/src/content-path'
import { plainWordsOf } from '../../packages/shared/src/tokenize'
import { CEFR_LEVELS, normalizeLevel } from '../../packages/shared/src/level'
import { DEFAULT_LANG, normalizeLang, profileOf } from '../../packages/shared/src/lang'
import { VOICES, voiceOf } from '../../packages/shared/src/voices'
import { TAG_VOCABULARY, filterKnownTags, normalizeTags, unknownTagsOf } from '../../packages/shared/src/tags'
import { normalizeTips } from '../../packages/shared/src/types/content'
import { EMPATHY_INSTRUCTION, INSTRUCTION_MAX, instructionProblem, normalizeInstruction } from '../../packages/shared/src/instruction'
import { addDays, isValidDay, today } from '../../packages/shared/src/day'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const WEB_DIR = join(HERE, 'web')

/** ⭐ jupin skill 产出的待发布区（本机文件，不属于任何环境；发布才由用户在这里发起） */
const pendingStore = createPendingStore()

/**
 * ⚠️⚠️ **提示词与规则是进程启动时读进内存的** —— 改了它们**不重启**，生成出来的还是旧口径，
 *    而输出**看起来完全正常**（只是旧文案又回来了）。这个坑真实踩到过两次：
 *      · DB 列改名后，旧进程还在查 `pron_level`（报错倒是看得见）；
 *      · 改完 challenge / advice 提示词没重启，生成出来的还是旧口径（**完全静默**）。
 *
 *    ⚠️ 静态文件（web/ 下那几个）**不受影响**：它们是每个请求现读盘的，
 *       所以改了 app.js / index.html 刷新就生效 —— 只有 .ts 会被冻在启动那一刻。
 *
 *    ⇒ 启动时记下这几个文件的 mtime，生成前比一次，变了就往任务日志里塞一行醒目提示。
 */
const LOADED_FILES = [
  join(HERE, 'server.ts'),
  join(HERE, '..', 'pipeline', 'src', 'lib', 'article-meta.ts'),
  join(HERE, '..', 'pipeline', 'src', 'lib', 'word-info.ts'),
]
const LOADED_MTIMES = new Map<string, number>()
for (const f of LOADED_FILES) {
  try {
    LOADED_MTIMES.set(f, statSync(f).mtimeMs)
  } catch {
    // 读不到就算了：这个守卫是"提醒"，不该让服务起不来
  }
}

/** 有文件在启动后被改过 ⇒ 返回一句警告；一致就返回 null */
function staleCodeWarning(): string | null {
  const changed: string[] = []
  for (const [f, t] of LOADED_MTIMES) {
    try {
      if (statSync(f).mtimeMs !== t) changed.push(basename(f))
    } catch {
      /* ignore */
    }
  }
  if (changed.length === 0) return null
  return (
    '⚠️⚠️ ' + changed.join('、') + ' 在进程启动后被改过 —— 本次生成用的还是**旧代码**，' +
    '结果可能不符合当前口径。重启（pnpm admin）后再跑一次。'
  )
}
/* ================================================================
 * ⭐⭐ 服务端（唯一写入方）
 * ================================================================
 *
 * ⚠️⚠️ **admin 不再直连数据库**（2026-09 用户定的分工）。两个理由，第二个更硬：
 *    ① 连不上：dev/prod 的库没开外网地址（实测 `IsOpenPubNetAccess=false`），
 *       本机只有 local 能连 —— 而"这个库在不在公网"是运维决定，不该是管理台的前置条件；
 *    ② **两套写入逻辑**：admin 原来自己写 insert/update(articles)，服务端也写，
 *       两份必然分叉（真实案例：标签顺序 —— admin 读关联表拿到字母序，保存时改掉了正文的顺序）。
 *    ⇒ 写入全部走 `/api/admin/*`（服务端），admin 只是它的一个客户端。
 *
 * ⚠️ 读**暂时仍走库**（列表/详情/排期）：那是"看"，不是"改"——
 *    先把**写入**收成一条路（分叉只发生在写入侧）。读的收口是下一步，不混在这次里。
 *
 * ⚠️ 两个键都在 `.env.<mode>` 里读：
 *    · `ADMIN_API_URL` —— 管理台去哪找服务端（**一个名字**，环境由文件区分）；
 *    · `ADMIN_TOKEN`   —— 与服务端同一个值（服务端拿它校验，管理台拿它当 Bearer）。
 * ⚠️ **绝不猜地址**：dev/prod 必须显式配 —— 猜错的失败方式是"连到别的环境去改内容"。
 */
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

interface AdminApiResult {
  ok: boolean
  error?: string
}

/** 调一次 `/api/admin/*`：JSON 体 */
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

/**
 * ⭐ 这个环境现在**能不能用**（登录时的准入判断）。
 *
 * @returns 不能用的原因；能用时返回 null
 *
 * ⚠️ 判据分环境（见 /api/login 里的说明）：`local` 探库 + 探服务端；
 *    `dev` / `prod` **只探服务端** —— 那些库从本机连不上是设计如此（没有外网入口），
 *    不该因此把管理台挡在门外（那正是用户报的那个故障）。
 */
async function envProblem(mode: Mode): Promise<string | null> {
  // local：库和服务端都在本机，两个都值得探
  if (mode === 'local') {
    const t = await targetOf(mode)
    const dbProblem = t.url ? t.error : t.note || '连不上'
    if (dbProblem) return '本机库连不上：' + dbProblem
  }

  const api = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!api) return '.env.' + mode + ' 里没有 ADMIN_API_URL（管理台去哪找服务端）'
  if (!token) return '.env.' + mode + ' 里没有 ADMIN_TOKEN（与服务端要同一个值）'
  try {
    const res = await fetch(api + '/api/admin/articles', {
      headers: { Authorization: 'Bearer ' + token },
    })
    if (res.status === 401) return '服务端拒绝了令牌（ADMIN_TOKEN 与那个环境不一致）'
    if (res.status === 503) return '那个环境的服务端没配 ADMIN_TOKEN（内容管理接口未启用）'
    if (!res.ok) return '服务端返回 HTTP ' + res.status
  } catch (err) {
    return '连不上服务端 ' + api + '：' + (err as Error).message
  }
  return null
}

/**
 * ⭐ 读句子列表 —— 走服务端接口（**不再连库**）。
 *
 * ⚠️⚠️ 为什么读也必须走接口（用户实测的故障）：dev/prod 的库**没开外网地址**，
 *    admin 直连只会超时 —— 症状是"管理台打不开某个环境"，而真正的边界是
 *    "这台机器能不能连到那个库"。走接口之后，管理台只需要服务端地址 + 令牌。
 *
 * @param q      搜索词（服务端筛；客户端只拿到最近 200 条，自己筛会漏）
 * @param opts.activeOnly 只要上线的
 * @param opts.ids       只要这些 id（拆句时"这句库里有没有"用）
 */
async function fetchArticles(
  mode: Mode,
  q = '',
  opts: { activeOnly?: boolean; ids?: string[] } = {},
): Promise<Array<Record<string, unknown>>> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL（管理台去哪找服务端）')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN —— 与云上那个值要一致')

  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (opts.activeOnly) params.set('active', '1')
  if (opts.ids?.length) params.set('ids', opts.ids.join(','))
  const qs = params.toString()

  const res = await fetch(base + '/api/admin/articles' + (qs ? '?' + qs : ''), {
    headers: { Authorization: 'Bearer ' + token },
  })
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    data?: { items?: Array<Record<string, unknown>> }
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? 'HTTP ' + res.status + '（读句子列表失败）')
  }
  return json.data?.items ?? []
}

/**
 * ⭐ **删一条句子**（走服务端接口）。
 *
 * ⚠️ 服务端**有用户数据就拒绝**（成绩/参与/收藏）并返回 409 + 引用数 ——
 *    这里把引用数**原样带回给界面**，让人看清"这句挂着多少条历史"。（没有 force：
 *    拒绝就是拒绝 —— 要让它不再出现，正确的动作是**下架**。）
 *
 * @returns `{ ok, refs, error }`；`refs` 只在"需要 force"时有值
 */
async function deleteArticle(
  mode: Mode,
  id: string,
): Promise<{ ok: boolean; refs?: Record<string, number>; error?: string }> {
  const base = serverUrlOf(mode)
  const token = varsOf(mode).ADMIN_TOKEN
  if (!base) throw new Error('.env.' + mode + ' 里没有 ADMIN_API_URL')
  if (!token) throw new Error('.env.' + mode + ' 里没有 ADMIN_TOKEN')

  const res = await fetch(base + '/api/admin/articles/' + encodeURIComponent(id), {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + token },
  })
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    data?: { refs?: Record<string, number> }
  }
  if (res.ok && json.ok) return { ok: true }
  return { ok: false, refs: json.data?.refs, error: json.error ?? 'HTTP ' + res.status }
}

/** ⭐ 读一条句子（整条）—— 走服务端接口 */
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

/** 调一次 `/api/admin/*`：multipart 传音频 */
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

/**
 * 调一次 `/api/admin/articles/{id}/timing` —— 把逐词时间戳入库。
 *
 * ⚠️ **响度包络不走这条**：它由服务端在收到音频时自己算（见 apps/server 的
 *    services/audio-envelope.ts），这里只送 items，服务端会保留已经算好的包络。
 */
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

/* ================================================================
 * ⭐ 待发布 → 环境（jupin skill 的发布出口）
 * ================================================================ */

/** 上传待发布记录里的封面两档图（meta 与 server 的 /cover 接口同形） */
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

/**
 * 把一条待发布候选发布到**一个**环境。
 *
 * ⚠️ 顺序固定：先建/更新为草稿 → 传两音色音频 → 传各自的 timing → 传封面 → 最后置 isActive。
 *    任何一步失败，这一条在该环境都**还不是已上线状态**（草稿可重试补齐）；
 *    绝不能先上线再补资产 —— 那样用户会看到一条没声音 / 没时间戳的句子。
 * ⚠️ 该环境已有同 id 且已上线 ⇒ 视作已发布（不重传、不重复扣费）。
 */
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

/**
 * ⭐ 重新生成待发布候选的两音色标准音 + timing（改正文 / 改念法后走这里）。
 * 先把两音色都合成成功，再覆盖 pending 文件；任一步失败旧文件不动。
 */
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

/** 写待发布封面的两档文件 + meta（手工上传 / 自动搜图共用） */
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

const STATE_FILE = join(HERE, '.state.json')

const args = process.argv.slice(2)
const PORT = Number(args[args.indexOf('--port') + 1]) || 4983

/** ⚠️ LLM / fish 的凭据都在 .env.local —— 这个进程自己要用，先加载 */
loadEnv('local')

/* ================================================================
 * 环境
 * ================================================================ */

type Mode = (typeof MODES)[number]

interface Target {
  mode: Mode
  /** 库连接串；null = 连不上（note 里写为什么） */
  url: string | null
  note: string
  /**
   * ⭐ **真实试一次查询**的错误信息（null = 能用）。
   *
   * ⚠️⚠️ 为什么不能只看「连接串解析出来了」：
   *    云托管的 MySQL 是「服务器通、库不一定在」—— 实例重建后是一张白纸，
   *    `jushuo` 这个库要等一次部署去自举建库。
   *    实测 prod 就是这样：能连上服务器，但每条查询都报
   *    `Unknown database 'jushuo'`。
   *    只看连接串的话，界面上 prod 是**可点的**，点进去句库空白 + 一行原始 MySQL 错，
   *    而真实原因（这个环境还没初始化）完全看不出来。
   */
  error: string | null
  /** 上次探测的时间戳（探一次要过网，缓存 30 秒） */
  probedAt: number
}

/** 读某个环境那份 env（.env 打底 + .env.<mode> 覆盖），**不改 process.env** */
function varsOf(mode: Mode): Record<string, string> {
  return { ...parseEnvFile(resolve(ROOT, '.env')), ...parseEnvFile(envFileOf(mode)) }
}

/**
 * ⭐ dev / prod 的库在云上，而**内网地址只在容器里通** ——
 *    本机要连只能走「外网地址」，它得先去控制台开。
 *    这里用云托管自己的 API 查（与 tools/seed-cloud.mjs 同一套），不让人手抄地址。
 */
async function publicDbAddress(mode: Mode): Promise<string | null> {
  if (mode === 'local') return null
  const envId = varsOf(mode).WXCLOUD_ENV_ID
  if (!envId) return null
  try {
    const require = createRequire(resolve(ROOT, 'package.json'))
    const CLI = resolve(ROOT, 'node_modules/@wxcloud/cli/lib')
    const { DescribeWxCloudBaseRunDBClusterDetail } = require(CLI + '/api/cloudapiDirect')
    const { setApiCommonParameters } = require(CLI + '/api/common')
    setApiCommonParameters({ region: 'ap-shanghai' })
    const d = await DescribeWxCloudBaseRunDBClusterDetail({ EnvId: envId })
    const net = d?.NetInfo ?? {}
    if (d?.DbInfo?.IsOpenPubNetAccess && net.PubNetAddress) return String(net.PubNetAddress)
    return null
  } catch (err) {
    console.warn('[admin] 查数据库外网地址失败：' + (err as Error).message)
    return null
  }
}

async function resolveTarget(mode: Mode): Promise<Target> {
  const vars = varsOf(mode)
  if (mode === 'local') {
    const url = vars.DATABASE_URL ?? ''
    return { mode, url: url || null, note: url ? '' : '.env.local 里没有 DATABASE_URL', error: null, probedAt: 0 }
  }
  const pub = await publicDbAddress(mode)
  if (!pub) {
    return {
      mode,
      url: null,
      note: '数据库没开外网地址（云托管控制台 → MySQL → 网络信息 → 开启外网地址），本机连不上',
      error: null,
      probedAt: 0,
    }
  }
  const user = vars.MYSQL_USERNAME ?? 'root'
  const pass = encodeURIComponent(vars.MYSQL_PASSWORD ?? '')
  const db = vars.MYSQL_DATABASE ?? 'jushuo'
  return {
    mode,
    url: 'mysql://' + user + ':' + pass + '@' + pub + '/' + db,
    note: '',
    error: null,
    probedAt: 0,
  }
}

const targets = new Map<Mode, Target>()

/** 探测结果的有效期：探一次要过网（云库还可能冷启动），不能每个请求都探 */
const PROBE_TTL_MS = 30_000

/**
 * ⭐ 真查一次，回答「这个环境**能不能用**」，而不只是「连不连得上」。
 *
 * ⚠️ 查 `articles` 表而不是 `SELECT 1`：admin 要用的就是这张表，
 *    一次探测同时覆盖两种坏状态 ——
 *      · 库不存在（实例重建后的白纸）→ Unknown database 'jushuo'
 *      · 库在但没跑迁移 → Table 'jushuo.articles' doesn't exist
 *    两种对运营说的是同一句话：这个环境还没初始化好（跑一次部署即可）。
 * ⚠️ 绝不让它抛：探测失败本身就是**结果**，要显示给人看。
 */
async function probeOf(t: Target): Promise<string | null> {
  if (!t.url) return t.note || '没有连接串'
  /**
   * ⚠️⚠️ 这里**只能**走 probeDatabase（单连接），绝不能走 dbOf(池)：
   *    dbOf 内部要回调 targetOf 拿连接串，而 targetOf 又把「写进缓存」
   *    放在探测之后 ⇒ 立刻变成 probe → dbOf → targetOf → probe 的无限互递归。
   *    实测症状不是报错，是**堆内存涨到 4GB 后 OOM 崩掉**（每次递归还真的会去查一遍云 API）。
   */
  return probeDatabase(t.url)
}

async function targetOf(mode: Mode): Promise<Target> {
  const hit = targets.get(mode)
  if (hit && Date.now() - hit.probedAt < PROBE_TTL_MS) return hit
  const t = hit ?? (await resolveTarget(mode))
  t.error = await probeOf(t)
  t.probedAt = Date.now()
  targets.set(mode, t)
  return t
}

/**
 * 每个环境一个连接池（懒建）。
 *
 * ⚠️ 走 apps/server 的 createDb 而不是在这里 createPool：池参数（timezone/bigint）
 *    必须和线上服务逐字一致，抄一份迟早会漂。见 db/index.ts 的注释。
/**
 * ⚠️⚠️ 这里**曾经有一组连接池**（`pools` + `dbOf(mode)`），2026-09 删除。
 *
 *    原因：管理台改成**全程走 HTTP**（`/api/admin/*`）—— 它不再需要连任何库。
 *    而「能不能连上那个库」曾经是「管理台能不能用某个环境」的隐藏前置条件：
 *    dev/prod 的库没有外网入口 ⇒ 切过去就报连不上（用户实测的故障）。
 *
 *    ⚠️ 只留下 `probeDatabase`（登录页选环境时**探一次**能不能连上）——
 *    它是「看」，用单连接、不建池；用途是告诉人「这个环境的库现在通不通」，
 *    不是拿来跑业务查询的。
 */

/* ================================================================
 * 会话（签名 cookie，无状态；密钥落 .state.json，重启不掉线）
 * ================================================================ */

/**
 * 日期解析：YYYY-MM-DD / today / tomorrow / +N。
 * ⚠️ 与旧 CLI 同口径 —— 运营嘴里说的就是「明天」和「+3」。
 */
function resolveDate(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  if (s === 'today') return today()
  if (s === 'tomorrow') return addDays(today(), 1)
  const rel = /^\+(\d{1,3})$/.exec(s)
  if (rel) return addDays(today(), Number(rel[1]))
  return isValidDay(s) ? s : null
}

/** 把外部输入收窄成 Mode（环境名是**不可信输入**，绝不允许直接落进 S.env） */
function modeOf(v: unknown): Mode | null {
  const s = String(v ?? '')
  return (MODES as readonly string[]).includes(s) ? (s as Mode) : null
}

function loadState(): { secret: string; env: Mode } {
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'))
    // ⚠️ 落盘的值可能是老版本写下的/被人手改过，必须当作不可信输入校验一遍
    const env = (MODES as readonly string[]).includes(raw.env) ? (raw.env as Mode) : 'local'
    if (raw.secret) return { secret: raw.secret, env }
  } catch {
    /* 第一次跑：下面会建 */
  }
  const fresh: { secret: string; env: Mode } = { secret: randomBytes(32).toString('hex'), env: 'local' }
  writeFileSync(STATE_FILE, JSON.stringify(fresh, null, 2))
  return fresh
}

let S = loadState()

function saveState(): void {
  writeFileSync(STATE_FILE, JSON.stringify(S, null, 2))
}

const signed = (exp: number) => createHmac('sha256', S.secret).update(String(exp)).digest('hex')

function issueCookie(): string {
  const exp = Date.now() + 7 * 86400000
  return exp + '.' + signed(exp)
}

function cookieOk(raw: string | undefined): boolean {
  if (!raw) return false
  const dot = raw.indexOf('.')
  if (dot < 0) return false
  const exp = Number(raw.slice(0, dot))
  if (!Number.isFinite(exp) || exp < Date.now()) return false
  const want = signed(exp)
  const got = raw.slice(dot + 1)
  if (got.length !== want.length) return false
  return timingSafeEqual(Buffer.from(got), Buffer.from(want))
}

/** 管理员口令 —— 没配就现生成一个写回 .env.local，并**打在控制台**（不猜、不默认） */
function ensureAdminCredentials(): { user: string; pass: string; generated: boolean } {
  const user = process.env.ADMIN_USER || 'admin'
  const existing = process.env.ADMIN_PASSWORD
  if (existing) return { user, pass: existing, generated: false }
  const pass = randomBytes(9).toString('base64url')
  writeEnvVar(envFileOf('local'), 'ADMIN_PASSWORD', pass)
  process.env.ADMIN_PASSWORD = pass
  return { user, pass, generated: true }
}

const ADMIN = ensureAdminCredentials()

/* ================================================================
 * 文章 id 的形状
 * ================================================================ */

/**
 * 文章 id 的正则 —— **从唯一的长度常量拼出来**。
 * ⚠️ 不要在这里写死 {16}：长度定义在 shared/constants（schema 的列宽也用它），
 *    写死就是第二个会漂的真相（上一版这里就是 4 处写死的 {64}）。
 */
const ID_HEX = '[0-9a-f]{' + ARTICLE_ID_LENGTH + '}'
/**
 * ⚠️⚠️ 单条句子的路径**刻意不锁死十六进制**（2026-09 改）。
 *
 * 原来这里是 `^/api/articles/([0-9a-f]{16})$`，于是**非哈希 id 的历史行无法处理**：
 * 读它 404（文案还是误导人的"没有这个接口"）、**删它也 404** ⇒ 数据永远清不掉。
 * （真实案例：dev 上的 `zzdev653288`，是服务端还不校验 id 时期留下的。）
 *
 * ⇒ 形状校验放宽成"像 id 就行"（不做路径穿越）；**id 是否规范只对"新建"提要求** ——
 *   写入时服务端自己算哈希、对不上就 400（见 apps/server/src/routes/admin.ts）。
 *   这样历史脏行至少能被**打开、看清、删掉**。
 */
const RE_ARTICLE = new RegExp('^/api/articles/([A-Za-z0-9_-]{4,64})$')
/** ⭐ 单句「重新生成标准音」（`POST /api/articles/<id>/audio`）—— 改了念法档位之后用 */
const RE_REGEN_AUDIO = new RegExp('^/api/articles/([A-Za-z0-9_-]{4,64})/audio$')
const RE_AUDIO = new RegExp('^/api/audio/(' + ID_HEX + ')(\\.uk)?\\.mp3$')
/** ⭐ 封面字节：/api/cover/<id>.jpg 与 /api/cover/<id>.thumb.jpg（管理台预览用） */
const RE_COVER = new RegExp('^/api/cover/([A-Za-z0-9_-]{4,64})(\\.thumb)?\\.jpg$')
/** ⭐ 手工换封面：管理台把 multipart 原样转给服务端（它才有 ADMIN_TOKEN + 对象存储） */
const RE_COVER_UPLOAD = new RegExp('^/api/articles/([A-Za-z0-9_-]{4,64})/cover$')
const RE_COVER_AUTO = new RegExp('^/api/articles/([A-Za-z0-9_-]{4,64})/cover/auto$')
/** ⭐ 手工按 URL 换封面：同源代理拉图，浏览器再交给 canvas 裁剪 */
const COVER_PROXY_PATH = '/api/cover/proxy'

/* ================================================================
 * HTTP 小工具
 * ================================================================ */

function send(res: ServerResponse, status: number, body: unknown): void {
  const isText = typeof body === 'string'
  const text = isText ? body : JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(text)
}

function ok(res: ServerResponse, data: unknown): void {
  send(res, 200, { ok: true, data })
}

/**
 * @param data 附加数据（可选）—— 给"错误但客户端需要细节"的情况用。
 *    ⚠️ 目前唯一用处：删除被拒（409）时把**引用数**带回去，
 *    界面才能说出"这句挂着 11 条成绩"，而不是笼统一句"删不了"。
 */
function fail(res: ServerResponse, err: unknown, status = 400, data?: unknown): void {
  send(res, status, {
    ok: false,
    error: err instanceof Error ? err.message : String(err),
    ...(data === undefined ? {} : { data }),
  })
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(Buffer.from(c))
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error('请求体不是 JSON')
  }
}

function cookieOf(req: IncomingMessage, key: string): string | undefined {
  const raw = req.headers.cookie ?? ''
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === key) return part.slice(i + 1)
  }
  return undefined
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
}

/**
 * 发一个静态文件。
 *
 * ⚠️⚠️ 必须支持 `Range`，而且这不是「省流量」的优化，是**功能开关**：
 *    浏览器只有在服务端支持 range 请求时才会把媒体标成 seekable；
 *    否则 `audio.seekable` 是 [0,0]，给 `currentTime` 赋值会被**夹回 0** ——
 *    症状就是「点词定位播放整个失效：点哪个词都在播句子开头」。
 *    （实测：文件已完整 buffered（0–3.3s）但 seekable=[0,0]，赋 1.59 读回 0。）
 *
 * ⚠️ 请求了 Range 但解析不出来（多区间 / 不可满足）时，这里**退回整份 200** ——
 *    严格说该回 416，但浏览器对 200 处理得很好，而多一个状态码分支就多一处要测。
 */
async function serveFile(req: IncomingMessage, res: ServerResponse, abs: string): Promise<void> {
  const buf = await readFile(abs)
  const type = MIME[extname(abs)] ?? 'application/octet-stream'
  const range = parseRange(req.headers.range, buf.length)

  if (range) {
    res.writeHead(206, {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Range': 'bytes ' + range.start + '-' + range.end + '/' + buf.length,
      'Content-Length': String(range.end - range.start + 1),
      'Cache-Control': 'no-store',
    })
    res.end(buf.subarray(range.start, range.end + 1))
    return
  }

  res.writeHead(200, {
    'Content-Type': type,
    // ⭐ 明确告诉浏览器「可以按字节取」—— 这是它判断「能 seek」的依据
    'Accept-Ranges': 'bytes',
    'Content-Length': String(buf.length),
    'Cache-Control': 'no-store',
  })
  res.end(buf)
}

/* ================================================================
 * 句库
 * ================================================================ */

/**
 * ⭐ 正文 —— **从 `articles` 表的列组装**（2026-09 用户定：内容只走 admin，一列 = 一个事实）。
 *
 * ⚠️ 这里以前是"按 id 推出一个文件路径、读本机仓库里那个 json"（`contentAbsPathOf`）。
 *    那套的直接后果：**换台机器 / 在别的环境上打开 admin，详情页就报
 *    「正文不在本机仓库里，改不了」** —— 因为"能不能改"取决于本机有没有那个文件，
 *    而不是取决于库。
 * ⚠️ 返回值的形状仍然是 `ArticleContent`（调用方不用改），
 *    但 `id` 是**组装时补上的**（库里不重复存它）。
 */
async function contentOf(mode: Mode, id: string): Promise<Record<string, unknown> | null> {
  /**
   * ⚠️ 走服务端接口（`GET /api/admin/articles/:id`）—— 2026-09 改成"全程 HTTP"。
   *    之前这里是"按 id 查库 + 组装"，而 dev/prod 的库没有外网入口 ⇒
   *    管理台切到那些环境就**连不上**（用户实测的故障）。
   *    返回的形状仍是 `ArticleContent`（调用方不用改），`id` 由服务端一并给出。
   */
  const row = await fetchArticle(mode, id)
  if (!row || row.text === null || row.text === undefined) return null
  return {
    id: row.id,
    text: row.text,
    translation: row.translation ?? '',
    words: row.words ?? [],
    ...(row.links ? { links: row.links } : {}),
    ...(row.scores ? { scores: row.scores } : {}),
    ...(row.challenge ? { challenge: row.challenge } : {}),
    ...(row.advice ? { advice: row.advice } : {}),
    ...(row.tags ? { tags: row.tags } : {}),
    /**
     * ⚠️⚠️ **这些列必须一起回传**：`PUT /api/articles/:id` 是"不传就沿用"
     *    —— 只要 contentOf 少了 difficulty，管理台改一次 instruction / 译文
     *    就会把难度静默写成 null（2026-12-11 真实丢数据）。
     */
    difficulty: row.difficulty ?? null,
    instruction: row.instruction ?? null,
    tips: Array.isArray(row.tips) ? row.tips : [],
  }
}

/** 列表：全部从库读（正文也已经是库里的列） */
async function listArticles(mode: Mode, q: string, limit: number) {
  /**
   * ⚠️ 列表**走服务端接口**（`GET /api/admin/articles`）—— 不连库。
   *    以前这里是"查库 + 用 contentOf 逐条读正文"，而那条链在 dev/prod 上根本走不通
   *    （库没有外网入口）⇒ 管理台切环境就报"连不上"。这就是用户实测的那个故障。
   *
   * ⚠️ 搜索交给**服务端**（`?q=`）：客户端只拿最近 200 条，自己筛会漏掉更老的句子，
   *    而那种错看起来像"数据丢了"。
   * ⚠️ `limit` 现在只是**本机再截一刀**（服务端固定回最多 200 条）。
   */
  const rows = await fetchArticles(mode, q, {})
  const out = rows.slice(0, limit).map((r) => {
    return {
      id: String(r.id),
      isActive: Boolean(r.isActive),
      /** ⭐ 难度标签（A1..C2，LLM 直出、服务端只校验） */
      difficulty: r.difficulty ?? null,
      /** ⭐ 语言（ISO 639-1） */
      lang: r.lang ?? DEFAULT_LANG,
      /** ⭐ 发布时间（草稿为 null）—— 列表里替代原来的标签列展示 */
      publishedAt: typeof r.publishedAt === 'string' ? r.publishedAt : null,
      /** ⭐ 这一句的音频条目（一个音色一条） */
      audios: Array.isArray(r.audios) ? r.audios : [],
      text: typeof r.text === 'string' ? r.text : null,
      translation: typeof r.translation === 'string' ? r.translation : null,
      /**
       * ⚠️ 标签用服务端给的那一列（`articles.tags`，由正文物化）。
       * ⚠️ 不要 .sort()：顺序有意义（第一个标签最重要）。
       */
      tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
      words: Array.isArray(r.words) ? r.words : [],
      /** ⭐ 封面记录（有就显示缩略图） */
      cover: r.cover ?? null,
    }
  })
  return out
}

/**
 * ⭐ 把一条句子的字段写进正文 JSON（本机仓库）+ 库里那一行。
 * ⚠️ **只改字段，不动 text** —— text 一改就是另一条句子（id = sha256(text) 前 16 位），
 *    那是「新增」而不是「编辑」。
 */
/**
 * ⚠️⚠️ 这里**曾经有 validateWords**（校验手工改过的逐词播放区间：条数、≥300ms、
 *    不越过音频时长）—— 随「点词播放改走微信 TTS」一起删掉了（2026-09）：
 *    正文里不再有 startMs/endMs，也就没有"坏区间"可校验。
 *    现在词表是**只读的派生数据**（由流水线按正文算出），这个台子只展示它。
 */
/**
 * 正文 JSON 的**绝对**路径（本机仓库）—— 内容寻址：文件名就是 id。
 * ⚠️ 名字里带 Abs：服务端那边有个同义的 `contentPathOf(id)`，它返回的是
 *    **相对静态根的 URL 路径**（`/content/articles/<id>.json`）。两者不能混。
 */
function contentAbsPathOf(id: string): string {
  // ⚠️ 相对路径用 shared 的唯一实现；这里只把它钉到本机仓库根
  return resolve(ROOT, contentPathOf(id).replace(/^\/+/, ''))
}

/**
 * ⭐ 校验**人工改过**的词表（详情页那个对话框）。
 *
 * ⚠️⚠️ 为什么必须严：词表是朗读页逐词渲染与点按的唯一依据 —— 条数错一位、
 *    或 `text` 与正文切出来的词不一致，就变成「点这个词、看那个词的信息」，
 *    而**没有任何报错**（界面看起来完全正常）。
 *    `content-files.test.ts` 在 CI 上查同一组不变量，存进去坏值下一次 pnpm test 就红。
 */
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

/**
 * 只改正文 JSON 里的指定字段（其余原样保留）。
 *
 * ⚠️ 合并而不是覆盖：正文里还有 pipeline 写进去的 words / 未来可能加的字段，
 *    这个台子不该假装自己知道正文的完整形状。
 */
/**
 * ⚠️⚠️ 这里原来是 `writeContentFile()` —— 把正文**写进本机仓库**的
 *    `content/articles/<id>.json`。2026-09 已删除那套：
 *    · 句子的真相现在在**服务端的 `articles` 表**（写入唯一走 `/api/admin/*`）；
 *    · 写本机文件还会连带出"换台机器就改不了"（详情页报「正文不在本机仓库里」）。
 *
 * ⇒ 生成流程改成：**在内存里准备好内容 → 第③步一次性调接口入库**。
 *   `writeContentFile` 这个名字保留成一个显式报错的桩，免得别处再顺手写文件。
 */
function writeContentFile(): never {
  throw new Error(
    'admin 不再写本机正文文件（2026-09）：内容只进服务端的 articles 表，走 /api/admin/*',
  )
}

/**
 * ⭐ 写入一条句子 —— **调服务端的 `/api/admin/articles/:id`**（2026-09 用户定的分工）。
 *
 * ⚠️⚠️ 这里以前是"写本机正文文件 + `insert(articles)` + 刷派生索引"三件事。
 *    三件事现在都不在 admin 做了：
 *    · 正文文件那套整个取消（句子的真相在服务端库里）；
 *    · 写库改成调接口（**写入只剩服务端一条路**，不会再出现"两份 SQL 分叉"，
 *      例如标签顺序：admin 读关联表拿到字母序、保存时改掉了正文里的顺序）；
 *    · 派生索引由服务端的写入路径负责（difficulty/tags 由 scores 与 text 算出）。
 *
 * @returns 这次之后是不是"已发布"（供调用方写日志）
 */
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


/**
 * ⭐ 生成任务：LLM 出译文/难度/标签 → fish 出标准音 → 词级区间落盘 → 建一条**草稿行**。
 *
 * ⚠️ 为什么生成时就建行（而不是只写文件）：loadSeedArticles 会扫 content/articles/*.json
 *    并**按默认值**插入（isActive 默认 true）—— 只写文件不建行，下一次部署它就直接上线了。
 *    建一条 draft 行（isActive=false）就把这条堵死，和 CLI 的 add-sentence 也是同一套。
 * ⚠️ 为什么是异步任务：fish 一句要几秒到十几秒，同步 HTTP 会超时（也会让人以为卡死）。
 */

interface Job {
  status: 'running' | 'done' | 'error'
  step: string
  log: string[]
  result?: Record<string, unknown>
  error?: string
}

const jobs = new Map<string, Job>()

/** 一条候选 + 它现在的处境（`exists` = 内容已在盘上 ⇒ 生成那一步直接跳过） */
interface SplitItem extends ArticleCandidate {
  id: string
  exists: boolean
}

/** 一条的结局 —— 界面上就是「入库列表」里那一行 */
interface IngestResult {
  id: string
  text: string
  translation: string
  /** 难度标签（A1..C2）；未定时 null（界面据此标红） */
  difficulty: ArticleLevel | null
  challenge: string
  tips: StudyTip[]
  tags: string[]
  /** ⭐ 念法指令（界面上可改；null = 中性朗读） */
  instruction: string | null
  status: 'done' | 'skipped' | 'failed'
  error?: string
}

/**
 * ⭐ 第一步：LLM 把多段输入拆成 1–N 条 + 纠错 + 给出四条元数据（**不落盘、不生成音频**）。
 *
 * ⚠️ 去重在这里就先算出来给界面看：`exists` 为真的条目在生成那一步会被跳过，
 *    省掉的正是**唯一按量花钱**的 TTS（顺序的理由见 spec.md 第九节）。
 */
async function runSplit(job: Job, text: string): Promise<void> {
  // ⚠️ 先喊一声"代码可能过期了" —— 见 staleCodeWarning 的说明（这是静默错，最值得防）
  const stale = staleCodeWarning()
  if (stale) job.log.push(stale)
  // ⚠️ 拆分是**代码按空行**做的（shared 的 splitParagraphs，确定性）——
  //    模型只负责纠错 + 四项元数据，见 spec.md 第九节
  job.step = 'LLM：纠错 + 难度 / 标签（分段由代码按空行做）'
  /**
   * ⭐ LLM 之后再**确定性地**去掉句尾的作者署名（`… else.—Margaret Mead`）。
   *    放在这里而不是 prompt 里：署名形式很固定，代码比模型稳；而且它在算 articleId 之前，
   *    所以落库的正文与 id 一致。
   */
  const list = (await gradeArticles(text)).map((c) => ({ ...c, text: stripAttribution(c.text) }))
  const items: SplitItem[] = []
  const seen = new Set<string>()
  /**
   * ⚠️ "这句库里有没有"的判据原来是看本机有没有那个正文文件。
   *    文件那套取消之后改成**查库**（读仍走库，见文件头）——
   *    一次查完这批 id，别在循环里逐条查。
   */
  const ids = list
    .map((c) => articleIdOf(c.text))
    .filter((id, i, arr) => arr.indexOf(id) === i)
  /**
   * ⚠️ "这句库里有没有"改走接口（`?ids=` 一次问一批）—— 不连库。
   *    原来这里查 dev/prod 的库，而那条路在这些环境上根本通不了。
   */
  const existingIds = new Set(
    ids.length ? (await fetchArticles(S.env, '', { ids })).map((r) => String(r.id)) : [],
  )
  for (const c of list) {
    const id = articleIdOf(c.text)
    // ⚠️ 批内去重：输入里同一句出现两次时只留一条（否则同一份音频会生成两次）
    if (seen.has(id)) continue
    seen.add(id)
    items.push({ ...c, id, exists: existingIds.has(id) })
  }
  if (items.length === 0) throw new Error('模型没拆出任何句子 —— 输入是英文吗？')
  for (const it of items) {
    job.log.push(
      (it.exists ? '⏭ 已存在 ' : '· ') + it.id + '  ' + (it.difficulty ?? '—') + '  ' + it.text,
    )
    if (it.rejected) {
      job.log.push('    ❌ 不符合标准：' + (it.rejectReason || '没有共鸣点'))
    } else {
      job.log.push('    标签：' + it.tags.join(' / ') + '    宣言：' + it.challenge)
      for (const tip of it.tips) job.log.push('    [' + tip.kind + '] ' + tip.text)
    }
  }
  job.step = '完成'
  job.status = 'done'
  job.result = {
    items,
    existsCount: items.filter((i) => i.exists).length,
    /** ⭐ 念法指令的长度上限（前端不硬编码一份数字） */
    instructionMax: INSTRUCTION_MAX,
  }
}

/**
 * ⭐ 第二、三步：批量落正文 → 批量 TTS → 批量入库（草稿）。
 *
 * ⚠️⚠️ **顺序是刻意的，别改成「逐条一条龙」**（理由见 spec.md 第九节）：
 *    ① 正文先全部落盘 —— TTS 的词级时间戳要写回它，文件不存在就没有可写回的地方；
 *    ② 再批量跑 TTS —— 这是唯一按量花钱的一步，放在最后意味着前面任何一条不合格都不用花钱；
 *    ③ 最后才写库（草稿）。中途挂掉时库里不会留半成品行。
 * ⚠️ `exists` 的条目**直接跳过**：内容已经在了，不重复花那份钱。
 * ⚠️ 单条失败**不拖垮整批**：记下错误继续跑，结果里逐条给出 status。
 * ⚠️⚠️ **id 一律按 text 重算**，不信客户端传来的那个 —— 候选的正文是可以在界面上手改的，
 *    改了正文就是另一条内容（id = sha256(text)）；沿用旧 id 会把音频写到错误的文件上。
 */
/**
 * ⭐ 入库后顺手补封面（默认自动选一张；编辑之后可在详情页手工换）。
 *
 * 为什么要起子进程：抓图/选图/本地压缩都在 `tools/fetch-covers.ts` 里，
 * 而它依赖图库 Key 与本地 Python/Pillow。管理台不重抄一份，直接复用那条生产命令。
 * ⚠️ 封面失败**不算入库失败**：正文与音频已经好了，日志里留一条可重跑即可。
 */
function generateCover(mode: Mode, id: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolvePromise) => {
    /**
     * ⚠️ 必须显式把**这个模式**的 env 传下去：管理台是进程级的多环境，
     *    进程里可能已经带着上一个环境的 ADMIN_TOKEN；loadEnv 会"进程优先"跳过文件，
     *    子进程就会报"缺少 ADMIN_TOKEN"。
     */
    const vars = varsOf(mode)
    execFile(
      'npx',
      ['--yes', 'tsx', 'tools/fetch-covers.ts', '--env', mode, '--id', id, '--apply'],
      { cwd: ROOT, timeout: 180_000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, ...vars, CI: '1' } },
      (err, stdout, stderr) => {
        if (err) {
          const tail = String(stderr || stdout || err.message).trim().split('\n').slice(-3).join(' ')
          resolvePromise({ ok: false, error: tail })
        } else {
          resolvePromise({ ok: true })
        }
      },
    )
  })
}

async function runIngest(job: Job, mode: Mode, incoming: SplitItem[]): Promise<void> {
  const items = incoming
    .map((it) => ({ ...it, text: String(it.text ?? '').trim(), instruction: EMPATHY_INSTRUCTION }))
    .filter((it) => it.text !== '')
    .map((it) => ({ ...it, id: articleIdOf(it.text) }))
  const results: IngestResult[] = []
  const base = (it: SplitItem): Omit<IngestResult, 'status' | 'error'> => ({
    id: it.id, text: it.text, translation: it.translation,
    difficulty: it.difficulty, challenge: it.challenge, tips: it.tips, tags: it.tags,
    instruction: it.instruction,
  })

  // ① 落正文
  job.step = '① 落正文（' + items.length + ' 条）'
  const prepared: Array<{ it: SplitItem; created: boolean; words: ArticleWordItem[]; links: string[] }> = []
  for (const it of items) {
    /**
     * ⚠️ 跳过判据：库里**已经有这一行且有正文** ⇒ 不重复生成（省一次 TTS 成本）。
     *    原来这里是 `existsSync(contentAbsPathOf(id))`（看本机文件）。
     */
    /**
     * ⚠️ 跳过判据：服务端那边**已经有这一行且有正文** ⇒ 不重复生成（省一次 TTS 成本）。
     *    原来查库（dev/prod 连不上），现在走接口。
     */
    /** ⚠️ 不符合标准（没有共鸣标签 / 标签越界）的候选**绝不生成**：省掉按量计费的 TTS */
    if (it.rejected) {
      results.push({ ...base(it), status: 'failed', error: it.rejectReason || '不符合标准（没有共鸣标签）' })
      job.log.push('❌ 不符合标准，跳过：' + it.text.slice(0, 40) + '  ' + (it.rejectReason || ''))
      continue
    }
    const unknown = unknownTagsOf(it.tags)
    if (unknown.length > 0) {
      results.push({ ...base(it), status: 'failed', error: '标签不在词表内：' + unknown.join(' / ') })
      job.log.push('❌ 标签不在词表内，跳过：' + it.text.slice(0, 40) + '  ' + unknown.join(' / '))
      continue
    }
    const tags = filterKnownTags(it.tags)
    if (tags.length === 0) {
      results.push({ ...base(it), status: 'failed', error: '没有共鸣标签（词表外的标签一律不收）' })
      job.log.push('❌ 没有共鸣标签，跳过：' + it.text.slice(0, 40))
      continue
    }
    /** 只保留词表内、最多 2 个（后续 upsert 用的是 it.tags） */
    it.tags = tags

    const alreadyRows = await fetchArticles(mode, '', { ids: [it.id] })
    if (alreadyRows[0]?.text) {
      results.push({ ...base(it), status: 'skipped' })
      job.log.push('⏭ 库里已有正文，跳过（省一次生成）：' + it.id + '  ' + it.text.slice(0, 40))
      continue
    }
    /**
     * ⚠️ 难度标签必须在场（界面会拦住"未定"，这里再兜一道）。
     *    2026-12-08 起没有"三个判据分"了 —— LLM 直接给 A1..C2。
     */
    if (it.difficulty === null) {
      results.push({ ...base(it), status: 'failed', error: '缺少难度标签（A1..C2）' })
      job.log.push('❌ 缺少难度标签：' + it.text.slice(0, 40))
      continue
    }
    /**
     * ⚠️ "是不是新建的"原来是 `!existsSync(contentAbsPathOf(id))`（看本机有没有那个文件）。
     *    文件那套已经取消 ⇒ 改成问库（读仍走库，见文件头）：
     *    库里没有这一行 = 新建。
     */
      const existingRow = (await fetchArticles(mode, '', { ids: [it.id] }))[0]
      const created = !existingRow
    /**
     * ⭐ 词表**按最终正文重算**，不用 split 那一步算好的那份：
     *    候选正文可以在界面上手改，而音节 / 音标 / 句重音 / 连读**都是从正文算出来的** ——
     *    直接用旧的会与正文错位（症状是「点这个词、看那个词的信息」，**没有任何报错**）。
     *    ⚠️ 只有**句中释义**需要模型，所以它由前端原样带回来（meanings）。
     *    ⚠️⚠️ 以前这里用的是 `it.words`，而前端**根本不带这个字段** ⇒ 新句子落了空词表
     *        （用户 2026-09 发现：正文有，词表是 []）。实测就是这么翻的车。
     */
    const info = buildWordInfo({ text: it.text, meanings: it.meanings })
    /**
     * ⚠️ 这一步**不再落盘**（2026-09）：内容只进服务端的库。
     *    算好的词表挂在 prepared 上，第③步连同其余字段一次性调接口写入。
     */
    prepared.push({ it, created, words: info.words, links: info.links })
  }

  // ② 批量 TTS
  job.step = '② fish：整句标准音（' + prepared.length + ' 条）'
  /**
   * ⚠️⚠️ **`ok` 要连 `prod` 一起带上** ✗（⭐ 2026-10-09 修 ✓）
   *
   *    ⚠️ 原来只 `ok.push(p)` ✗ ⇒ ⚠️ **`prod.audioPath` 被丢掉了** ✓
   *    ⇒ ⭐ 而第③步之后正需要那个路径去上传对象存储 ✓
   */
  const ok: Array<{
    p: (typeof prepared)[number]
    /** 每种音色各一份（Betty 美 / Eric 英），共用同一条 instruction */
    prod: Record<string, Awaited<ReturnType<typeof produceStandardAudio>>>
  }> = []
  for (const p of prepared) {
    try {
      // ⚠️ 只合成整句（逐词音频随「点词改走微信 TTS」删掉了）；
      //    ⭐ 但**逐词时间戳要留**：原声播放的逐词高亮 + 底部渐变光都靠它，
      //      对齐数据只在合成这一刻有（见下面第③步的入库）
      const prod: Record<string, Awaited<ReturnType<typeof produceStandardAudio>>> = {}
      for (const voice of profileOf(DEFAULT_LANG).voices) {
        prod[voice] = await produceStandardAudio(p.it.id, p.it.text, {
          force: true,
          instruction: p.it.instruction,
          accent: voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us',
        })
      }
      const voices = Object.keys(prod)
      job.log.push(
        '🔊 ' + p.it.id + '  ' +
          voices
            .map((v) => (voiceOf(v)?.label ?? v) + ' ' + prod[v]!.alignment.audioDuration.toFixed(2) + 's')
            .join(' / ') +
          ' / ' + prod[voices[0]!]!.wordCount + ' 个词',
      )
      ok.push({ p, prod })
    } catch (err) {
      /**
       * ⚠️ 失败时删掉**这次新建**的正文：留着它，下次部署 loadSeedArticles 会扫到，
       *    并按 DB 默认值（isActive 默认 true）插进库 —— 等于悄悄上线一句没音的句子。
       *    已有文件（重新生成同一句）不能删，那不是这次新建的。
       */
      /**
       * ⚠️ 这里原来会删掉"这次新建的本机正文文件"用来回滚。
       *    文件那套已取消 ⇒ **没有东西需要回滚**：这一条还没入库（入库在第③步，
       *    只处理音频成功的那批），所以失败就是"什么都没留下"。
       */
      results.push({ ...base(p.it), status: 'failed', error: (err as Error).message })
      job.log.push('❌ 生成失败（未入库）：' + p.it.id + '  ' + (err as Error).message)
    }
  }

  // ③ 入库（草稿）
  job.step = '③ 入库（草稿）+ 上传对象存储'
  for (const { p, prod } of ok) {
    try {
      await upsertArticle(mode, {
        id: p.it.id, text: p.it.text, translation: p.it.translation,
        lang: DEFAULT_LANG,
        difficulty: p.it.difficulty,
        challenge: p.it.challenge, tips: p.it.tips, tags: p.it.tags, publish: false,
        instruction: p.it.instruction,
        // ⚠️ 词表必须一起写：它原来靠"第①步写文件"带进去，文件没了就得显式传
        words: p.words, links: p.links,
      })
      /**
       * ⭐⭐ **把刚生成的音频【上传到对象存储】** ✗（⭐ 2026-10-09 补 ✓）
       *
       *    ⚠️⚠️ **这是整条流水线一直缺的一步** ✗：
       *       ⭐ `produceStandardAudio` 只写到**本机** `content/audio/{id}.mp3` ✓
       *       ⚠️ 而 `Dockerfile` 早就不 `COPY content` 了（⭐ 用户明确要求：
       *          "内容产物不是源码" ✓）⇒ ⚠️ **那台机器上的文件【云端永远看不到】** ✓
       *       ⇒ ⭐ 结果：⭐ **库里 `standard_audio` 是空、前端拉不到音频** ✓✓
       *         （⭐ 用户实测："在 admin 中添加句子，音频写不到 prod 的对象存储" ✓）
       *
       *    ⚠️ **顺序不能换** ✗：⭐ 这个接口要求那一行**已经存在** ✓
       *       （⭐ 服务端会 `404 句子不存在（先写入句子再传音频）` ✓）
       *       ⇒ ⭐ 所以必须**在 `upsertArticle` 之后** ✓
       *
       *    ⚠️ 上传失败**不算这一条失败** ✗ —— ⚠️ 正文已经入库了 ✓
       *       ⭐ 只记日志，⭐ 让人看得见、可以重传 ✓
       */
      try {
        const uploaded: Record<string, boolean> = {}
        for (const voice of Object.keys(prod)) {
          const bytes = await readFile(prod[voice]!.audioPath)
          const up = await adminApiUploadAudio(mode, p.it.id, bytes, voice)
          if (up.ok) {
            uploaded[voice] = true
            job.log.push('☁️ 已上传对象存储（' + (voiceOf(voice)?.label ?? voice) + '）：' + p.it.id)
          } else {
            job.log.push(
              '⚠️ 音频上传失败（' + (voiceOf(voice)?.label ?? voice) + '，正文已入库，可重传）：' + p.it.id + '  ' + (up.error ?? ''),
            )
          }
        }
        /**
         * ⭐⭐ **逐词时间戳跟着同一批音频入库**（用户 2026-12-08：新句子没有响度节奏的那次）。
         *
         *    ⚠️ 对齐数据**只在合成这一刻存在** —— 音频传进对象存储就拿不回来了，
         *      所以必须在"音频刚传完"这同一步写进 `articles.timing`。
         *    ⚠️ 用**会被播放的那条**音频的对齐（美音优先）：两条口音的时间轴差一点点，
         *      拿英音的时间戳去配美音的音频，逐词高亮会整体偏一点。
         *    ⭐ 响度包络**不在这里传**：服务端收到音频时已经自己算好了（items 不会覆盖它）。
         */
        const primary = Object.keys(prod).find((v) => uploaded[v]) ?? null
        if (primary) {
          const items = timingItemsOf(p.it.text, prod[primary]!.alignment)
          if (!items) {
            job.log.push('⚠️ 对齐段数与词数对不上，逐词时间戳未入库（高亮退回等分估算）：' + p.it.id)
          } else {
            const r = await adminApiUploadTiming(mode, p.it.id, primary, items)
            job.log.push(
              r.ok
                ? '🕒 逐词时间戳已入库（' + (voiceOf(primary)?.label ?? primary) + '，' + items.length + ' 词）：' + p.it.id
                : '⚠️ 逐词时间戳入库失败（可在这句上点「重新生成标准音」补）：' + p.it.id + '  ' + (r.error ?? ''),
            )
          }
        }
      } catch (err) {
        job.log.push('⚠️ 音频/时间戳上传异常（正文已入库，可重传）：' + p.it.id + '  ' + (err as Error).message)
      }
      /** ⭐ 默认自动补一张封面（编辑可在详情页换）；失败不影响入库 */
      try {
        const cov = await generateCover(mode, p.it.id)
        job.log.push(cov.ok ? '🖼️ 封面已补：' + p.it.id : '⚠️ 封面未补（可稍后重跑）：' + p.it.id + '  ' + (cov.error ?? ''))
      } catch (err) {
        job.log.push('⚠️ 封面异常（可稍后重跑）：' + p.it.id + '  ' + (err as Error).message)
      }

      results.push({ ...base(p.it), status: 'done' })
      job.log.push('✓ 入库（草稿）：' + p.it.id)
    } catch (err) {
      results.push({ ...base(p.it), status: 'failed', error: (err as Error).message })
      job.log.push('❌ 入库失败：' + p.it.id + '  ' + (err as Error).message)
    }
  }

  job.step = '完成'
  job.status = 'done'
  job.result = {
    items: results,
    done: results.filter((r) => r.status === 'done').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    failed: results.filter((r) => r.status === 'failed').length,
  }
}

/**
 * ⭐ 第四步：批量发布（或下架）—— 只动库里的发布位，**不重写正文**。
 *
 * ⚠️ `publishedAt` 只在**草稿 → 已发布**那一刻写（与 upsertArticle 同一条规矩）：
 *    反复发布会把它刷成「最后一次编辑时间」，那就答非所问了。
 * ⚠️ 顺手刷一次派生索引：正文可能被手工改过（难度 / 标签）。
 */
  async function setPublishedBatch(
    mode: Mode,
    ids: string[],
    publish: boolean,
  ): Promise<Array<{ id: string; ok: boolean; error?: string }>> {
    /**
     * ⚠️ 走接口（**读一条 → 原样写回、只改 `isActive`**）—— 不连库。
     *
     * ⚠️⚠️ 为什么必须"原样写回"：`PUT /api/admin/articles/:id` 是**按列覆盖**的，
     *    只传 isActive 会把正文清空 ⇒ 先把整条读出来再盖上发布位。
     *    （发布状态只有 `is_active` 一列；`published_at` 由服务端在
     *      "草稿 → 上线"那一刻自己写，所以这里不传时间。）
     */
    const out: Array<{ id: string; ok: boolean; error?: string }> = []
    for (const id of ids) {
      try {
        const row = await fetchArticle(mode, id)
        if (!row) {
          out.push({ id, ok: false, error: '句子不存在' })
          continue
        }
        const res = await adminApi(mode, 'PUT', '/api/admin/articles/' + id, {
          text: row.text,
          translation: row.translation ?? '',
          scores: row.scores ?? null,
          challenge: row.challenge ?? '',
          advice: row.advice ?? '',
          tags: row.tags ?? [],
          words: row.words ?? [],
          links: row.links ?? [],
          isActive: publish,
        })
        out.push(res.ok ? { id, ok: true } : { id, ok: false, error: res.error })
      } catch (err) {
        out.push({ id, ok: false, error: (err as Error).message })
      }
    }
    return out
  }

/**
 * ⚠️ 这里**曾经有 runRegenerateAudio**（「重做标准音」的异步任务）——
 *    用户 2026-09 要求去掉：那个动作当年是为了修**逐词切片的坏区间**才需要的，
 *    而逐词音频已经不存在（点词走微信 TTS）；整句音频坏了，重跑 `pnpm content:audio`
 *    或重新生成更干净，不必在管理台里再留一个入口。
 */

/** 把一个后台任务登记进内存表并立刻开跑（HTTP 立刻返回 jobId） */
function startJob(run: (job: Job) => Promise<void>): string {
  const jobId = randomBytes(8).toString('hex')
  const job: Job = { status: 'running', step: '排队', log: [] }
  jobs.set(jobId, job)
  void run(job).catch((err) => {
    job.status = 'error'
    job.error = err instanceof Error ? err.message : String(err)
  })
  return jobId
}

/* ================================================================
 * 路由
 * ================================================================ */

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const path = url.pathname

  // ---- 静态 ----
  if (!path.startsWith('/api/')) {
    const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
    const abs = resolve(WEB_DIR, rel)
    /**
     * ⚠️ 必须比到「分隔符边界」，不能只 startsWith(WEB_DIR)：
     *    `resolve(WEB_DIR, '../webfoo/x')` 得到的是 **webfoo** 目录下的文件，
     *    它的字符串前缀恰好是 .../web —— 只做前缀比较就把它放出去了。
     */
    if (abs !== WEB_DIR && !abs.startsWith(WEB_DIR + sep)) return send(res, 403, 'forbidden')
    if (existsSync(abs)) return serveFile(req, res, abs)

    /**
     * ⭐ SPA 回退：`/articles`、`/article/<id>` 是**客户端路由**，盘上没有对应文件，
     *    所以没有扩展名的路径一律交给 index.html，由前端自己解析。
     * ⚠️ 只对「不像静态资源」的路径回退：否则一个写错的 `/app.js` 会返回 200 的 HTML，
     *    浏览器报的错会离真正的原因（文件名写错了）十万八千里。
     */
    if (!extname(rel)) return serveFile(req, res, join(WEB_DIR, 'index.html'))
    return send(res, 404, 'not found')
  }

  // ---- 登录 ----
  if (path === '/api/login' && req.method === 'POST') {
    const b = await body(req)
    if (String(b.user ?? '') !== ADMIN.user || String(b.password ?? '') !== ADMIN.pass) {
      return fail(res, '账号或密码不对', 401)
    }
    /**
     * ⭐ 环境**在登录时选定**，而不是登录后再切。
     *
     * ⚠️ 为什么不给「登录后随便切」：这个台子的每个动作都会落到某个环境的库上
     *    （改译文、发布、排期、重生成音频），环境是「这次会话的前提」，
     *    不是一个随时可拨的显示开关。放登录页还有个实际好处 ——
     *    选一个坏环境会**当场**失败并说明原因，而不是登录成功之后
     *    句库空白 + 一行原始报错。
     * ⚠️ 选定的环境写进 .state.json：下次登录默认还是它（登录页会预选）。
     */
    const wanted = modeOf(b.env) ?? S.env
    /**
     * ⭐⭐ **准入条件 = 服务端接口能不能通**（2026-09 改；"切 dev 连不上"的第二个卡点）。
     *
     * ⚠️⚠️ 原来这里是"探一次库"（`targetOf` + `probeDatabase`）——
     *    那是管理台**直连库**时代的判据。现在它全程走 HTTP、根本不碰库，
     *    于是出现荒唐的结果：**服务端明明能用，却因为"本机连不上那个库"被拒绝登录**。
     *    用户报的"admin 启动后无法连接 dev 环境" = 这里 + 读路径，两处一起造成的。
     *
     * ⇒ 按环境分层判断，每层只问它真正需要的东西：
     *    · `local`：库与服务端都在本机，**两个都探**（哪个出问题都值得当场说清）；
     *    · `dev` / `prod`：只问**服务端** —— 那些库从本机连不上是设计如此（无外网入口）。
     */
    const problem = await envProblem(wanted)
    if (problem) return fail(res, wanted + ' 这个环境用不了：' + problem)

    if (wanted !== S.env) {
      S = { ...S, env: wanted }
      saveState()
    }

    res.setHeader('Set-Cookie', 'jushuo_admin=' + issueCookie() + '; Path=/; HttpOnly; SameSite=Lax')
    return ok(res, { user: ADMIN.user, env: S.env })
  }

  const authed = cookieOk(cookieOf(req, 'jushuo_admin'))
  if (path === '/api/session') return ok(res, { authed, user: authed ? ADMIN.user : null, env: S.env })

  /**
   * ⭐ 环境列表**不需要登录**：环境是在登录页选的（见 /api/login），
   *    登录页得先知道有哪些环境、哪些能用。
   * ⚠️ 泄漏面可以接受：只有环境名和「能不能用」，没有任何凭据；
   *    而这个进程只监听 127.0.0.1，本来就不是对外服务。
   */
  if (path === '/api/envs') {
    const labels: Record<string, string> = { local: '本机 Docker', dev: '云托管 dev', prod: '云托管 prod' }
    const list = []
      /**
       * ⚠️⚠️ 可用性判据与登录**同一套**（`envProblem`）—— 2026-09 改。
       *    原来这里是"探库能不能连"，于是 dev/prod 在登录页上永远标着"用不了"，
       *    而它们**其实能用**（管理台走服务端接口，不需要连库）。
       *    ⚠️ 两处判据必须一致：列表说"可用"、点进去却被拒，是最让人困惑的组合。
       */
      for (const m of MODES) {
        const problem = await envProblem(m)
        list.push({
          mode: m,
          label: labels[m],
          reachable: problem === null,
          note: problem,
        })
      }
    return ok(res, { current: S.env, list })
  }

  if (!authed) return fail(res, '未登录', 401)

  if (path === '/api/logout' && req.method === 'POST') {
    res.setHeader('Set-Cookie', 'jushuo_admin=; Path=/; Max-Age=0')
    return ok(res, {})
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

  // ---- 环境 ----
  // ---- 音频（预览；与小程序读的是同一份文件）----
  // ⚠️ 现在**只有整句**：逐词切片随「点词播放改走微信 TTS」一起删了（2026-09），
  //    所以这里也只剩 /<id>.mp3 一种形状。
  const audio = RE_AUDIO.exec(path)
  if (audio) {
    const id = audio[1]!
    const isUk = audio[2] === '.uk'
    const suffix = isUk ? '.uk.mp3' : '.mp3'
    const abs = resolve(ROOT, 'content/audio', id + suffix)
    /**
     * ⭐⭐ **本机优先；本机没有就回源到服务端** ✗（⭐ 2026-10-09 补 ✓）
     *
     *    ⚠️ 音频的唯一住址是**对象存储** ✗ ——
     *       ⭐ `content/` 早从 git 移除了（⭐ "内容产物不是源码" ✓）
     *    ⇒ ⚠️ 所以"本机有一份"只是**恰好在这台机器上生成过** ✓
     *      ⇒ ⭐ 别处生成的（⭐ 或换台机器跑 admin ✓）本机就没有 ✓✓
     *
     *    ⭐ 而服务端的 `GET /media/articles/<id>.mp3` 会 ⭐ **回退到对象存储读** ✓
     *      ⇒ ⭐ 转发给它，试听就不会"明明云端有音却听不到" ✓✓
     */
    if (existsSync(abs)) return serveFile(req, res, abs)

    const base = serverUrlOf(S.env)
    if (base) {
      try {
        const upstream = await fetch(base + '/media/articles/' + id + suffix)
        if (upstream.ok) {
          const buf = Buffer.from(await upstream.arrayBuffer())
          res.writeHead(200, {
            'Content-Type': upstream.headers.get('content-type') ?? 'audio/mpeg',
            'Content-Length': String(buf.byteLength),
            'Cache-Control': 'no-store',
          })
          res.end(buf)
          return
        }
        console.warn('[admin] 服务端也没有这条音频：' + id + ' → HTTP ' + upstream.status)
      } catch (err) {
        console.warn('[admin] 回源服务端失败：' + id + ' ← ' + (err as Error).message)
      }
    }
    return send(res, 404, 'not found')
  }

  // ---- 手动触发一次「自动选封面」（与入库后的自动补图同一条命令）----
  const autoCover = RE_COVER_AUTO.exec(path)
  if (autoCover && req.method === 'POST') {
    const r = await generateCover(S.env, autoCover[1]!)
    return r.ok ? ok(res, { id: autoCover[1], ok: true }) : fail(res, r.error || '自动选图失败', 502)
  }

  // ---- 手工按 URL 换封面：同源代理（浏览器 canvas 需要同源图，否则 CORS 污染）----
  if (path === COVER_PROXY_PATH && req.method === 'GET') {
    const raw = url.searchParams.get('url') || ''
    let target: URL
    try {
      target = new URL(raw)
    } catch {
      return fail(res, '图片 URL 不合法')
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return fail(res, '只支持 http/https 图片')
    try {
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 15_000)
      const upstream = await fetch(target.toString(), { signal: ac.signal, redirect: 'follow' })
      clearTimeout(timer)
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

  // ---- 手工换封面（multipart 原样转发；服务端是唯一写入方）----
  const coverUpload = RE_COVER_UPLOAD.exec(path)
  if (coverUpload && req.method === 'POST') {
    const id = coverUpload[1]!
    const base = serverUrlOf(S.env)
    const token = varsOf(S.env).ADMIN_TOKEN
    if (!base || !token) return fail(res, '这个环境没有 ADMIN_API_URL / ADMIN_TOKEN', 500)
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(Buffer.from(c))
    try {
      const upstream = await fetch(base + '/api/admin/articles/' + id + '/cover', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': req.headers['content-type'] ?? 'application/octet-stream' },
        body: Buffer.concat(chunks),
      })
      const text = await upstream.text()
      res.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(text)
      return
    } catch (err) {
      return fail(res, '上传封面失败：' + (err as Error).message, 502)
    }
  }

  // ---- 封面预览（与小程序读同一份；本机/云端都回源到服务端媒体路由）----
  const cover = RE_COVER.exec(path)
  if (cover) {
    const base = serverUrlOf(S.env)
    if (base) {
      try {
        const file = cover[1]! + (cover[2] ? '.thumb' : '') + '.jpg'
        const upstream = await fetch(base + '/media/covers/' + file)
        if (upstream.ok) {
          const buf = Buffer.from(await upstream.arrayBuffer())
          res.writeHead(200, {
            'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
            'Content-Length': String(buf.byteLength),
            'Cache-Control': 'no-store',
          })
          res.end(buf)
          return
        }
        console.warn('[admin] 服务端没有这张封面：' + file + ' → HTTP ' + upstream.status)
      } catch (err) {
        console.warn('[admin] 封面回源失败：' + (err as Error).message)
      }
    }
    return send(res, 404, 'not found')
  }

  // ---- 句库列表 ----
  if (path === '/api/articles' && req.method === 'GET') {
    const q = url.searchParams.get('q') ?? ''
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 200) || 200, 500)
    const list = await listArticles(S.env, q, limit)
    // ⚠️ 标签映射与档位顺序只给一份（服务端是唯一来源，前端不自己抄）
    return ok(res, {
      env: S.env,
      list,
      /** ⭐ 难度标签（A1..C2，顺序即由易到难）—— 前端不自己抄一份 */
      levelLabels: CEFR_LEVELS,
      /** ⭐ 可用的 TTS 音色（文案与管理台都用它，别写死 `us/uk`） */
      voices: VOICES,
      /** ⭐ 共鸣标签词表（唯一真相：packages/shared/src/tags.ts） */
      tagsVocabulary: TAG_VOCABULARY,
      defaultLang: DEFAULT_LANG,
    })
  }

  /**
   * ---- 批量入库：三步各一个入口 ----
   *
   * ⚠️ 拆成三个入口而不是一条龙，是为了让**人在中间看一眼**：
   *    拆分（LLM）→ 人确认/改 → 生成（TTS）→ 人勾选 → 发布。
   *    TTS 是唯一按量花钱的一步，放在人确认之后（理由见 spec.md 第九节）。
   */
  if (path === '/api/split' && req.method === 'POST') {
    const b = await body(req)
    const text = String(b.text ?? '').trim()
    if (!text) return fail(res, '缺少 text')
    const jobId = startJob((job) => runSplit(job, text))
    return ok(res, { jobId })
  }

  if (path === '/api/ingest' && req.method === 'POST') {
    const b = await body(req)
    const items = Array.isArray(b.items) ? (b.items as SplitItem[]) : []
    if (items.length === 0) return fail(res, '没有要生成的条目')
    const mode = S.env
    const jobId = startJob((job) => runIngest(job, mode, items))
    return ok(res, { jobId })
  }

  if (path === '/api/publish' && req.method === 'POST') {
    const b = await body(req)
    const ids = Array.isArray(b.ids) ? (b.ids as string[]) : []
    if (ids.length === 0) return fail(res, '没有要处理的条目')
    // ⚠️ 不带 publish 字段 = 发布；显式传 false 才是下架
    const publish = b.publish !== false
    return ok(res, { results: await setPublishedBatch(S.env, ids, publish) })
  }

  const jobPath = /^\/api\/jobs\/([0-9a-f]+)$/.exec(path)
  if (jobPath) {
    const j = jobs.get(jobPath[1]!)
    if (!j) return fail(res, '没有这个任务', 404)
    return ok(res, j)
  }

  // ---- 单条 ----
  const one = RE_ARTICLE.exec(path)
  if (one && req.method === 'GET') {
    const id = one[1]!
    /**
     * ⚠️ 不再直接查库：整条从**服务端接口**读（`contentOf` 已经走 `/api/admin/articles/:id`）。
     *    服务端返回的就是那一行，所以也不必再单独取一次。
     */
    const c = await contentOf(S.env, id)
      /**
       * ⚠️ 整条也从**接口**读（原来在这里自查库拿 `row`）—— 要的是几个列上的字段：
       *    `isActive` / `difficulty` / `publishedAt` / `theme`。
       *    `contentOf` 给的是正文那一份，两者互补。
       */
      const row = await fetchArticle(S.env, id)
      if (!row) return fail(res, '句库没有这一条', 404)
    if (!c) return fail(res, '句库没有这一条', 404)
    /**
     * ⚠️ 这里原来会查"这一句被排在哪些天"（`schedules` 表）。
     *    2026-09 排期表整体删除：句子归哪天由 `/api/articles/today?uid=` 的 24 小时窗口决定，
     *    所以**没有"排期"这个字段可给了** —— 前端也不再显示它。
     */
    const sched: Array<{ date: string }> = []
    return ok(res, {
      id: row.id,
      isActive: row.isActive,
      cover: row.cover ?? null,
      /** ⭐ 语言（ISO 639-1；入库后不可改） */
      lang: row.lang ?? DEFAULT_LANG,
      /** ⭐ 难度标签（A1..C2） */
      difficulty: row.difficulty ?? null,
      /**
       * ⭐ 给用户看的两句（挑战宣言 + 学习建议）—— 都已在库里（articles.challenge / articles.tips）。
       *    读出来给运营看：运营就是照它审的。
       */
      challenge: typeof c?.challenge === 'string' ? c.challenge : null,
      tips: c?.tips ?? row.tips ?? [],
      /** ⭐ 念法指令 —— 详情页可改；改完要重新生成这句的标准音才听得出来 */
      instruction: typeof row.instruction === 'string' ? row.instruction : null,
      /** ⭐ 详情页也要显示发布时间（列表里有，详情里没有会很奇怪） */
      publishedAt: typeof row.publishedAt === 'string' ? row.publishedAt : null,
      /**
       * ⭐ 朗读卡的配色。
       * ⚠️ 在这里就把 null 解析掉，前端不重算：配色算法只允许有一份实现
       *    （shared/theme.ts），浏览器端拿不到 @jushuo/shared（那是 TS）。
       */
        theme: (row.theme as string | null) ?? themeFromHash(String(row.id)),
      audios: Array.isArray(row.audios) ? row.audios : [],
      text: typeof c?.text === 'string' ? c.text : null,
      translation: typeof c?.translation === 'string' ? c.translation : '',
      /**
       * ⚠️ 标签读 **articles.tags 这一列**（派生值，与 difficulty 同一来源）。
       *    顺序有意义（第一个最重要），列里存的就是正文那份顺序 ⇒ 这里不排序。
       *    （踩过：以前读关联表得到的是排序后的顺序，一保存就把正文里的标签顺序改掉了。）
       */
      tags: Array.isArray(row.tags) ? row.tags : [],
      words: Array.isArray(c?.words) ? c.words : [],
      /** ⭐ 词间连读标注（与 words 一一对应；空串 = 不连）—— 详情页在两行之间显示它 */
      links: Array.isArray(c?.links) ? c.links : [],
      contentOnDisk: Boolean(c),
      /**
       * ⚠️ 常量跟着详情一起下发：**直接打开 / 刷新详情页**时不会先经过列表接口，
       *    没有它们页面会把档位显示成「未定」（前端不硬编码映射与公式，见 app.js）。
       */
      levelLabels: CEFR_LEVELS,
      voices: VOICES,
      tagsVocabulary: TAG_VOCABULARY,
      /** ⭐ 念法指令的长度上限 —— 前端不硬编码一份数字 */
      instructionMax: INSTRUCTION_MAX,
    })
  }

  /**
   * ---- 删除 ----
   *
   * ⚠️ 与「下架」（PUT 带 isActive:false）分工：下架留历史，删除**不可逆**；
   *    而**有用户数据时服务端直接拒绝**（409 + 引用数）——
   *    因为 participations 存的是原文快照（取自 articles），删了句子新记录就没处取内容了。
   * ⚠️ 409 的 `data.refs` **原样透传**给界面：人得看清"这句挂着 11 条成绩"再决定。
   */
  if (one && req.method === 'DELETE') {
    const id = one[1]!
    try {
      const r = await deleteArticle(S.env, id)
      if (!r.ok) {
        return fail(res, r.error ?? '删除失败', r.refs ? 409 : 400, r.refs ? { refs: r.refs } : undefined)
      }
      return ok(res, { id, refs: r.refs })
    } catch (e) {
      return fail(res, (e as Error).message, 500)
    }
  }

  /**
   * ---- 重新生成这一句的标准音 ----
   *
   * ⚠️ 为什么必须有这个入口：`instruction`（念法）是**只喂 TTS 的列** —— 在详情页改了它，
   *    不同步重合成，用户听到的还是上一档（"改了但没反应"）。
   * ⚠️ 只重跑**这一句**：`produceStandardAudio` 带 force，缓存键含档位，会真的重新请求引擎。
   * ⚠️ 顺序：先合成到本机 → 再走 `/api/admin/articles/:id/audio` 上传对象存储
   *    （服务端不转码，见标准音服务的说明）。
   */
  const regenAudio = RE_REGEN_AUDIO.exec(path)
  if (regenAudio && req.method === 'POST') {
    const id = regenAudio[1]!
    const row = await fetchArticle(S.env, id)
    if (!row) return fail(res, '句库没有这一条', 404)
    const text = typeof row.text === 'string' ? row.text : ''
    if (!text) return fail(res, '这条还没有正文，没法生成标准音', 400)
    try {
      const instruction = typeof row.instruction === 'string' ? row.instruction : null
      const out: Array<{ voice: string; durationMs: number; timing: number }> = []
      /** ⚠️ 每个音色都要传自己的 timing：偏英音的用户会用 Eric，缺了就只能按总时长等分，必错位 */
      for (const voice of profileOf(DEFAULT_LANG).voices) {
        const accent = voiceOf(voice)?.accent === 'uk' ? 'uk' : 'us'
        const prod = await produceStandardAudio(id, text, { force: true, instruction, accent })
        const bytes = await readFile(prod.audioPath)
        const up = await adminApiUploadAudio(S.env, id, bytes, voice)
        if (!up.ok) return fail(res, (voiceOf(voice)?.label ?? voice) + ' 音频上传失败：' + (up.error ?? '未知原因'), 502)
        const items = timingItemsOf(text, prod.alignment)
        const timing = items
          ? await adminApiUploadTiming(S.env, id, voice, items)
          : { ok: false, error: '对齐段数与词数对不上' }
        out.push({
          voice,
          durationMs: Math.round(prod.alignment.audioDuration * 1000),
          timing: timing.ok ? items!.length : 0,
        })
      }
      return ok(res, { id, voices: out, instruction })
    } catch (e) {
      return fail(res, (e as Error).message, 500)
    }
  }

  // ---- 保存 / 发布 ----
  if (one && (req.method === 'PUT' || req.method === 'POST')) {
    const id = one[1]!
    const b = await body(req)
    const c = await contentOf(S.env, id)
    if (!c) {
      return fail(res, '这条句子还没有正文（先在库里给它写上 text）')
    }
    const translation = String(b.translation ?? c.translation ?? '').trim()
    /**
     * ⭐ 难度：**不传就沿用旧值** —— 保存译文 / 标签不该把难度弄丢。
     * ⚠️ 现在它是**标签**（A1..C2），由运营在下拉里直接选；不再是"三个分算出来"。
     */
    const difficulty = normalizeLevel(b.difficulty ?? c.difficulty)
    if (b.difficulty !== undefined && b.difficulty !== null && difficulty === null) {
      return fail(res, '难度必须是 A1 / A2 / B1 / B2 / C1 / C2 之一')
    }
    /**
     * ⭐ 给用户看的两句：**都可以手改**（挑战宣言还要当分享卡标题）。
     * ⚠️ 学习建议是 `tips` 数组（kind: reading / grammar）；不传就沿用旧值。
     */
    const challenge =
      typeof b.challenge === 'string' ? b.challenge.trim() : (typeof c.challenge === 'string' ? c.challenge : '')
    const tips = b.tips !== undefined ? normalizeTips(b.tips) : normalizeTips(c.tips)
    /**
     * ⭐ 标签必须落在共鸣词表内（B139）：管理台手工改标签也不许越界。
     *    ⚠️ 只在**传了 tags** 时校验；不传的旧内容保持原样（等重归类）。
     */
    if (b.tags !== undefined) {
      /**
       * ⚠️ 存量是「增量追加」：已有的旧标签允许继续保留，只有**新出现的**越界标签才拒。
       *    这样管理台编辑老句子时不会把旧标签静默抹掉。
       */
      const existingTags = normalizeTags(c.tags)
      const unknown = unknownTagsOf(b.tags).filter((t) => !existingTags.includes(t))
      if (unknown.length > 0) return fail(res, '标签不在词表内：' + unknown.join(' / '))
    }
    const tags = normalizeTags(b.tags ?? c.tags)
    /**
     * ⭐ 念法指令：可手改（它是"这句该怎么念"，运营最清楚）。
     * ⚠️ 不合法（超长 / 写了口音或人设）= null（中性朗读）；不传就沿用库里旧值。
     * ⚠️ 改完**要重新生成这句的标准音**，否则音频还是上一版（见上面的 /audio 接口）。
     */
    const instruction =
      b.instruction !== undefined ? normalizeInstruction(b.instruction) : normalizeInstruction(c.instruction)
    if (b.instruction !== undefined) {
      const why = instructionProblem(b.instruction)
      if (why) return fail(res, why, 400)
    }

    /**
     * ⭐ 词表：**人工修正**用（对话框里改音标 / 句重音 / 音节 / 释义 / 技巧）。
     *
     * ⚠️ 必须校验：词表是朗读页逐词渲染与点按的依据，条数错一位就是
     *    「点这个词、看那个词的信息」，而**没有任何报错**。
     * ⚠️ `links` 不传就沿用正文里那份（词数没变，边界还是那些边界）。
     * ⚠️ 音节拼回来必须等于原词 —— 这是词表的核心不变量（CI 也查）。
     */
    let words: ArticleWordItem[] | undefined
    let links: string[] | undefined
    if (b.words !== undefined) {
      const check = validateWordTable(String(c.text ?? ''), b.words, b.links ?? c.links)
      if (check.error) return fail(res, check.error)
      words = check.words
      links = check.links
    }

    /**
     * ⚠️ 发布时间**只由服务端产生**（草稿 → 发布那一刻），客户端不能指定。
     *    这里明确**拒收**而不是静默忽略：不说的话，调用方会以为改成功了。
     */
    if (b.publishedAt !== undefined) {
      return fail(res, '发布时间不能手改：它表示「什么时候上的线」，只由「草稿 → 发布」那一刻产生')
    }

    // ⚠️ 不带 publish 字段 = **保持现状**（见 upsertArticle 的三态说明）
    const publish = await upsertArticle(S.env, {
      id,
      text: String(c.text ?? ''),
      translation,
      difficulty,
      challenge,
      tips,
      tags,
      instruction,
      publish: b.publish === undefined ? undefined : b.publish === true,
      words: words,
      links: links,
    })
    return ok(res, {
      id,
      translation,
      difficulty,
      challenge,
      tips,
      tags,
      /** ⭐ 保存后的发布状态 —— 唯一真相是 is_active（content_status 已删） */
      published: publish,
    })
  }

  /**
   * ⚠️⚠️ 这里**曾经有「排期」接口**（`POST /api/articles/:id/schedule`，把某一句钉到某天），
   *    2026-09 删除（用户定：**删掉 schedules 表与接口，统一用 today 接口**）。
   *
   *    它是那次删除里最"顺手"的一块：句子归哪一天不再需要人指定 ——
   *    `/api/articles/today?uid=` **按 24 小时窗口 + 这个用户的难度档**推荐（uid 可省略 = 匿名），
   *    所以"运营排期"这个动作连同它的全部约束（草稿不能排、一天一句、替换要报告）
   *    一起消失了。admin 现在只做"句子"这一件事。
   */

  /**
   * ⚠️ 这里**曾经有「重做标准音」接口**（POST /api/articles/:id/audio）——
   *    用户 2026-09 要求去掉。它当年是为修**逐词切片的坏区间**而生的，
   *    而逐词音频已经不存在了；整句音频坏了重跑 pnpm content:audio 更干净。
   */

  /**
   * ⚠️⚠️ 兜底文案要说**两种可能**，"没有这个接口"只对了一半 ——
   *    2026-09 真实踩到：访问 `/article/zzdev653288` 得到
   *    「没有这个接口：/api/articles/zzdev653288」，
   *    而真相是**句子的 id 不合法**（`z` 不是十六进制），路由正则当然不匹配。
   *    ⚠️ 那种行是"服务端还不校验 id"时期留下的历史脏数据（现在写入口已经拦住）。
   *    ⇒ 像 16 位、但含非十六进制字符的：直接说清"id 不合法"；
   *      真正形状不对的（长度都不是 16）：仍然报"没有这个接口"。
   */
  const looksLikeArticle = /^\/api\/articles\/([^/]+)$/.exec(path)
  if (looksLikeArticle && !/^[0-9a-f]{16}$/.test(looksLikeArticle[1]!)) {
    return fail(
      res,
      '这个 id 不合法：' + looksLikeArticle[1] + '（句子的 id 必须是 16 位十六进制 = sha256(正文) 前 16 位）' +
        '。这类行是服务端还不校验 id 时期留下的历史数据 —— 用 `node tools/fix-article-ids.mjs` 扫一遍即可。',
      404,
    )
  }
  return fail(res, '没有这个接口：' + path, 404)
}

/* ================================================================
 * 启动
 * ================================================================ */

const server = createServer((req, res) => {
  void handle(req, res).catch((err) => fail(res, err, 500))
})

server.listen(PORT, '127.0.0.1', () => {
  /**
   * ⚠️ 把**加载进来的**那几个 .ts 的时间打出来：改了它们必须重启本进程，
   *    而"没重启"这件事不会自己暴露（生成结果看起来完全正常）。
   */
  console.log('   提示词 / 规则（改动后必须重启本进程）：')
  for (const [f, t] of LOADED_MTIMES) {
    console.log('     ' + basename(f).padEnd(18) + new Date(t).toLocaleString('zh-CN'))
  }
  console.log('')
  console.log('⭐ 句拼 admin   http://127.0.0.1:' + PORT)
  console.log('')
  console.log('   账号：' + ADMIN.user)
  if (ADMIN.generated) {
    console.log('   口令（刚生成，已写进 .env.local 的 ADMIN_PASSWORD）：' + ADMIN.pass)
  } else {
    console.log('   口令：.env.local 里的 ADMIN_PASSWORD')
  }
  /**
   * ⚠️ 这里打印的是**记住的**环境，不是「最终会用哪个」——
   *    登录时 /api/envs 会真探一次，用不了就自动退回本机（见那个接口的注释）。
   *    所以写清楚，别让人以为服务端已经确认过它能用了。
   */
  console.log('   环境：在登录页用下拉框选（记住上次的 ' + S.env + '；不可用的会标出原因并选不中）')
  /**
   * ⚠️ 说清一个**已知边界**（不是缺陷，是单用户工具的设计）：
   *    「这次会话用哪个环境」存在**进程级**的 `.state.json` 里，不在 cookie 里 ——
   *    所以同时开两个浏览器会话时，**后登录的那个会改掉前一个的环境**。
   *    本机自用这样最简单（不需要会话管理）；若将来要多人共用一个台子，
   *    才需要把 env 放进 cookie 或按用户存。
   */
  console.log('   ⚠️ 多会话时环境是**进程级**的：后登录的会改掉前一个（本机自用无碍）')
  console.log('')
})
