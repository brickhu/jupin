import { timingSafeEqual } from 'node:crypto'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { and, count, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm'
import {
  DEFAULT_LANG,
  ENVELOPE_FRAME_MS,
  applyRead,
  articleIdOf,
  dayKey,
  isArticleKnowledge,
  isArticleStudy,
  isValidDay,
  normalizeLang,
  normalizeLevel,
  profileOf,
  validateArticleKnowledge,
  validateArticleStudy,
  validateWordReading,
  voiceOf,
} from '@jushuo/shared'

import { db } from '../db'
import { articles, submissions, users } from '../db/schema'
import { env } from '../env'
import {
  ArticleLangImmutableError,
  ArticleTextImmutableError,
  contentColumnsOf,
  saveArticleContent,
} from '../services/article-content'
import { audiosOf, pickAudio, saveAudioTiming } from '../services/article-audio'
import { writeEnvelopeForVoice } from '../services/audio-envelope'
import { attachLocalStandardAudio } from '../services/standard-audio'
import { articleRefsOf, deleteArticle } from '../services/article-delete'
import { rebuildParticipations } from '../services/participations'
import { storeStandardAudio } from '../services/standard-audio'
import { coverViewOf, storeCover } from '../services/article-cover'
import { summarizeAdErrors } from '../services/ad-events'
import {
  deletePlaylistWeight,
  listPlaylistWeights,
  normalizePlaylistWeightDate,
  upsertPlaylistWeight,
} from '../services/playlist-weights'
import {
  pushWxSearchArticle,
  syncWxSearchArticles,
  wxSearchArticleOf,
  wxSearchAutoMode,
} from '../services/wx-search'

/**
 * ⭐⭐ **内容管理接口**（只有 `tools/admin` 用）—— 2026-09 用户定的分工：
 *
 *     admin 把活干完（LLM 出内容字段 + fish 出音频 + 转码），
 *     然后**调这组接口**上传音频并写入 `articles`。
 *
 * ⚠️⚠️ 为什么不让 admin 直连数据库（它原来就是那样）：
 *    ① **连不上** —— dev/prod 的库没开外网地址（实测 `IsOpenPubNetAccess = false`），
 *       本机只有 local 能连；而"这个库在不在公网"是运维决定，不该成为管理台的前置条件。
 *    ② **两套写入逻辑** —— admin 自己写过 `insert(articles)` / `update(articles)`，
 *       服务端也写；两份必然分叉（真实案例：标签顺序，admin 读关联表拿了字母序，
 *       保存时把正文里的顺序改掉了）。
 *    ⇒ 写入只有这一条路：**服务端**。admin 只是它的一个客户端。
 *
 * ⚠️ 鉴权用 `ADMIN_TOKEN`（Bearer），**不是**用户身份那一套：
 *    这是运营侧接口，不做管理员账号体系（谁审批/轮换/审计是另一个工程）。
 *    **没配 = 503；配了但对不上 = 401** —— 绝不"没配就放行"。
 */
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  AdminArticleDeleteConflictSchema,
  AdminArticleDeleteResponseSchema,
  AdminArticleDetailResponseSchema,
  AdminArticleListResponseSchema,
  AdminArticleListQuerySchema,
  AdminArticleWriteResponseSchema,
  AdminAudioUploadResponseSchema,
  AdminCoverUploadResponseSchema,
  AdminEnvelopeResponseSchema,
  AdminPlaylistWeightDeleteQuerySchema,
  AdminPlaylistWeightDeleteResponseSchema,
  AdminPlaylistWeightListQuerySchema,
  AdminPlaylistWeightListResponseSchema,
  AdminPlaylistWeightWriteBodySchema,
  AdminPlaylistWeightWriteResponseSchema,
  errorResponse,
} from '../openapi/schemas'

export const adminRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/** 常数时间的字符串比较（长度不同直接 false —— 长度本身不是秘密） */
function sameSecret(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}

adminRoutes.use('*', async (c, next) => {
  const configured = env.ADMIN_TOKEN
  if (!configured) {
    /**
     * ⚠️ 没配口令时**拒绝服务**而不是放行：这组接口能改全站内容，
     *    "忘了配"绝不能等价于"谁都能写"。
     */
    return c.json({ ok: false, error: '服务端没有配置 ADMIN_TOKEN（内容管理接口未启用）' }, 503)
  }
  const header = c.req.header('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token || !sameSecret(token, configured)) {
    return c.json({ ok: false, error: 'ADMIN_TOKEN 不正确' }, 401)
  }
  await next()
})

/** 列表：给 admin 的表格用（只给必要字段，正文不整篇回传） */
const adminListRoute = createRoute({
  method: 'get',
  path: '/articles',
  tags: ['内容管理'],
  summary: '列出句子（管理台列表；支持搜索 / 发布状态筛选 / 一批 id）',
  security: [{ adminToken: [] }],
  request: { query: AdminArticleListQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminArticleListResponseSchema } },
      description: '成功',
    },
  },
})

adminRoutes.openapi(adminListRoute, async (c) => {
  /**
   * ⭐ 参数都是**可选**的，因为这个接口现在同时服务两件事：
    *    · admin 的列表（带搜索 / 发布状态筛选；筛选结果最多 200 条）；
   *    · admin 拆句时的"这句库里有没有"（一次问一批 id，见 `ids` 参数）。
   * ⚠️ 一次最多回 200 条：这是管理台，不是数据导出接口。
   */
  const q = (c.req.query('q') ?? '').trim()
  const activeParam = c.req.query('active')
  const idsParam = (c.req.query('ids') ?? '').trim()

  const where = []
  if (activeParam !== undefined) where.push(eq(articles.isActive, activeParam === '1'))
  if (idsParam) {
    const ids = idsParam.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 200)
    if (ids.length === 0) return c.json({ ok: true, data: { items: [] } }, 200)
    where.push(inArray(articles.id, ids))
  }

  const rows = await db
    .select({
      id: articles.id,
      text: articles.text,
      author: articles.author,
      translation: articles.translation,
      lang: articles.lang,
      difficulty: articles.difficulty,
      challenge: articles.challenge,
      tips: articles.tips,
      instruction: articles.instruction,
      tags: articles.tags,
      words: articles.words,
      links: articles.links,
      isActive: articles.isActive,
      publishedAt: articles.publishedAt,
      audios: articles.audios,
      theme: articles.theme,
      cover: articles.cover,
      createdAt: articles.createdAt,
    })
    .from(articles)
  .where(where.length ? and(...where) : undefined)
    .orderBy(desc(articles.createdAt))
    .limit(200)

  /**
   * ⚠️ 搜索在**服务端**做（而不是让 admin 自己筛）：admin 只拿到最近 200 条，
   *    前端筛的话就会"搜不到明明存在的老句子"，而那种错看起来像"数据丢了"。
   */
  /** ⭐ 出库前统一形状：lang/难度兜底、tips 空数组、audios 规范成记录数组 */
  const shapeRow = (r: (typeof rows)[number]) => ({
    ...r,
    lang: normalizeLang(r.lang) ?? DEFAULT_LANG,
    difficulty: normalizeLevel(r.difficulty),
    tips: r.tips ?? [],
    audios: audiosOf(r.audios),
  })
  const shaped = rows.map(shapeRow)

  const items = q
    ? shaped.filter(
        (r) =>
          (r.text ?? '').toLowerCase().includes(q.toLowerCase()) ||
          (r.translation ?? '').includes(q) ||
          (r.tags ?? []).some((t) => t.includes(q)),
      )
    : shaped

  return c.json({ ok: true, data: { items } }, 200)
})

/** 详情：整条（admin 的编辑表单要全部字段） */
const adminDetailRoute = createRoute({
  method: 'get',
  path: '/articles/{id}',
  tags: ['内容管理'],
  summary: '取一条句子（全量列）',
  security: [{ adminToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminArticleDetailResponseSchema } },
      description: '成功',
    },
    400: errorResponse('id 形状不对'),
    404: errorResponse('句子不存在'),
  },
})

adminRoutes.openapi(adminDetailRoute, async (c) => {
  const id = c.req.param('id')
  /**
   * ⚠️ 读取**不要求 id 是规范哈希**：历史脏行（服务端还不校验 id 时期建的，
   *    例如 `zzdev653288`）必须**能打开、看清、删掉** —— 否则永远清不掉。
   *    只有"**新建**"才要求规范（见下面 PUT）。
   */
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) {
    return c.json({ ok: false, error: 'id 形状不对（4–64 位字母数字下划线连字符）' }, 400)
  }
  const [row] = await db.select().from(articles).where(eq(articles.id, id)).limit(1)
  if (!row) return c.json({ ok: false, error: '句子不存在' }, 404)
  return c.json(
    {
      ok: true,
      data: {
        ...row,
        lang: normalizeLang(row.lang) ?? DEFAULT_LANG,
        difficulty: normalizeLevel(row.difficulty),
        tips: row.tips ?? [],
        audios: audiosOf(row.audios),
      },
    },
    200,
  )
})

/**
 * ⭐ 写入一条句子（新建或更新）—— **按列写**（2026-09 拆列之后，不再有 content 那整份 JSON）。
 *
 * ⚠️ 难度是**标签**（A1..C2），由调用方（LLM 生产）给，写入层只做 normalizeLevel 校验；
 *    `scores` 那套三个判据分已删除（2026-12-08）。
 * ⚠️ `id` 由客户端给：它是内容 hash（`sha256(text)` 前 16 位），
 *    生成那一刻就该定下来，服务端不重新算（换算法会让老 id 全失效）。
 */
const adminWriteRoute = createRoute({
  method: 'put',
  path: '/articles/{id}',
  tags: ['内容管理'],
  summary: '写入一条句子（新建或按列更新）',
  security: [{ adminToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminArticleWriteResponseSchema } },
      description: '成功',
    },
    400: errorResponse('参数不合法 / 新建时 id 与正文哈希不一致 / 更新时想改正文（句子不可修改）'),
  },
})

adminRoutes.openapi(adminWriteRoute, async (c) => {
  const id = c.req.param('id')
  /** ⚠️ 用 `unknown` 收：下面要靠"字段在不在"区分"没传"与"传了 null" */
  const body = await c.req.json<Record<string, unknown>>()
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k)

  const [existing] = await db.select().from(articles).where(eq(articles.id, id)).limit(1)
  const isCreate = !existing

  /**
   * ⚠️⚠️ **合并语义**（2026-09 修的真实数据事故）：
   *    这个接口原来是"整体覆盖"—— 调用方没传的列会被写成 null / 空数组。
   *    一次只带 `{text, translation}` 的调用就把那条句子的 **scores / tags / challenge / advice
   *    全清空了**（真发生在我自己的联调上）。危险的是**静默清空**，不是合并。
   *    ⇒ 更新时：**没传的列沿用库里已有的值**（传了才覆盖，传 null 也算显式清空）。
   *      新建时：只能按传进来的值建（没传就是空）。
   */
  const text = String(has('text') ? body.text ?? '' : existing?.text ?? '').trim()
  if (!text) return c.json({ ok: false, error: 'text（原文）不能为空' }, 400)

  /**
   * ⚠️⚠️ **新建时 id 必须等于正文的内容哈希** —— 服务端自己算一遍，对不上就 400。
   *
   * 为什么非要在这里拦（2026-09 真实踩到）：id 同时是主键、音频路径、客户端缓存 key，
   * 而**全仓库本该只有一处** `articleIdOf`（见 shared/article-id.ts 的说明）。
   * 服务端原先**根本没有那个式子**、照单全收调用方给的 id ⇒ 接口能建出 `zzdel358045`
   * 这种非哈希 id（同一句文本用不同 id 能建两行、管理台详情页对它报错）。
   *
   * ⚠️⚠️ **更新时不再做这条 id 校验** —— 因为"正文不可变"已经由写入层保证
   *    （`saveArticleContent` 的 `ArticleTextImmutableError`，见 services/article-content.ts）：
   *    改正文会被拒，没改正文则 id 本来就没变。这样**历史脏 id 的老行**终于能改其它列
   *    （译文 / 标签 / 发布状态）—— 原来那条 canonical 判断会把它们一起挡在门外。
   */
  const expectedId = articleIdOf(text)
  if (isCreate && id !== expectedId) {
    return c.json(
      {
        ok: false,
        error: `id 与正文不匹配：这条正文的 id 应该是 ${expectedId}（id = sha256(text.trim()) 前 16 位）`,
        data: { expectedId },
      },
      400,
    )
  }

  /**
   * ⚠️ 列的拼装走 `services/article-content.ts`（**唯一一处**）——
   *    路由不自己算 difficulty、不自己整 tags（那正是"两套写入逻辑"的开始，
   *    也是 domain-write-guard 会拦下来的事情）。
   */
  const pick = <T>(k: string, fallback: T): T => (has(k) ? (body[k] as T) : fallback)
  const cols = contentColumnsOf({
    text,
    author: pick('author', existing?.author ?? null),
    translation: pick('translation', existing?.translation ?? ''),
    lang: pick('lang', existing?.lang ?? DEFAULT_LANG),
    difficulty: pick('difficulty', existing?.difficulty ?? null),
    challenge: pick('challenge', existing?.challenge ?? null),
    tips: pick('tips', existing?.tips ?? []),
    instruction: pick('instruction', existing?.instruction ?? null),
    words: pick('words', existing?.words ?? []),
    links: pick('links', existing?.links ?? []),
    tags: pick('tags', existing?.tags ?? []),
  })
  if (isArticleKnowledge(cols.tips) && cols.words.length > 0) {
    const problems = validateArticleKnowledge(cols.tips, cols.text, cols.words)
    if (problems.length > 0) {
      return c.json({ ok: false, error: 'tips 不合法：' + problems.slice(0, 3).join('；') }, 400)
    }
  }
  if (isArticleStudy(cols.tips)) {
    const problems = validateArticleStudy(cols.tips, cols.text)
    if (problems.length > 0) {
      return c.json({ ok: false, error: '知识点不合法：' + problems.slice(0, 3).join('；') }, 400)
    }
    const wordProblems = validateWordReading(cols.words, cols.text)
    if (wordProblems.length > 0) {
      return c.json({ ok: false, error: '读法标注不合法：' + wordProblems.slice(0, 3).join('；') }, 400)
    }
  }

  /**
   * ⚠️⚠️ **正文不可变**（句子身份 = 正文哈希，见 services/article-content.ts）：
   *    改正文会抛 `ArticleTextImmutableError` —— 在这里翻成 400 + 一句能照做的指引。
   */
  try {
    const { created } = await saveArticleContent(id, cols, { isActive: body.isActive as boolean | undefined })

    /**
     * ⭐⭐ **发布那一刻顺手把标准音挂上**（仅本机模式；判据 = 盘上有没有那个 mp3）。
     *
     * ⚠️⚠️ 为什么写在这里：管理台的流程是「拆句 → 生成音频（落到 content/audio/）→ 发布」，
     *    而挂载这一列原来只在**种子/部署**那一步做 ⇒ 从管理台加的新句子
     *    在本机永远是 `audio: null`（用户实测的"新句子取音频失败"）。
     *    ⇒ 写入接口顺势补上：**只补空值、只在 STORAGE=local**，
     *      判据与种子完全共用 `attachLocalStandardAudio`（一条实现，不会漂）。
     * ⚠️ 云端**故意不写**：那一列的含义是"音频分发得出去"，要等上传到对象存储成功
     *    （见 services/standard-audio.ts 的说明）。
     */
    const audioKey = await attachLocalStandardAudio(id)

    console.log(
      `[admin] 写入句子 id=${id}（${created ? '新建' : '更新'}）` + (audioKey ? ' · 已挂标准音' : ''),
    )
    /**
     * ⚠️ 搜一搜内容接入：只在环境开启 WX_SEARCH_PUSH_MODE 时自动同步；失败仅记日志，
     *    不能让内容发布失败。草稿（从未上线的新句）不推。
     */
    const wxSearchMode = wxSearchAutoMode()
    if (wxSearchMode) {
      const row = await wxSearchArticleOf(id)
      if (row && (row.isActive || existing?.isActive === true)) {
        try {
          await pushWxSearchArticle(row, wxSearchMode, row.isActive ? 1 : 3)
        } catch (err) {
          console.warn(`[admin] 搜一搜同步失败 id=${id}：` + (err as Error).message)
        }
      }
    }
    return c.json({ ok: true, data: { id, created } }, 200)
  } catch (err) {
    if (err instanceof ArticleTextImmutableError || err instanceof ArticleLangImmutableError) {
      return c.json({ ok: false, error: err.message }, 400)
    }
    throw err
  }
})

/**
 * ⭐ **删除一条句子**（管理台的功能）。
 *
 * ⚠️⚠️ **有历史就拒绝**（409 + 引用数）—— 详见 `services/article-delete.ts` 顶部的理由：
 *    participations 要自足（存 text 快照）而快照取自 articles ⇒ 硬删会让新记录取不到内容；
 *    更要紧的是用户的"已挑战"历史会指向不存在的东西。
 *    ⇒ 日常用**下架**（`PUT` 带 `isActive:false`）；删除只用于"刚建错、还没人碰过"的句子。
 */
const adminDeleteRoute = createRoute({
  method: 'delete',
  path: '/articles/{id}',
  tags: ['内容管理'],
  summary: '删除一条句子（有用户数据时拒绝）',
  security: [{ adminToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminArticleDeleteResponseSchema } },
      description: '成功',
    },
    400: errorResponse('id 形状不对'),
    404: errorResponse('句子不存在'),
    409: { content: { 'application/json': { schema: AdminArticleDeleteConflictSchema } }, description: '有用户数据（成绩/参与/收藏）不能删；要下架请用 isActive' },
  },
})

adminRoutes.openapi(adminDeleteRoute, async (c) => {
  const id = c.req.param('id')
  // ⚠️ 删除同样不要求规范 id（理由见 GET 那条）—— 历史脏行必须删得掉
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) {
    return c.json({ ok: false, error: 'id 形状不对（4–64 位字母数字下划线连字符）' }, 400)
  }
  const row = await wxSearchArticleOf(id)
  if (!row) return c.json({ ok: false, error: '句子不存在' }, 404)

  const { deleted, refs } = await deleteArticle(id)
  if (!deleted) {
    /**
     * ⚠️ 409 而不是 400：这不是"请求写错了"，是"当前状态不允许" ——
     *    带上引用数，界面才能说清"这句有 11 条成绩，删不得，要下线请用下架"。
     */
    return c.json(
      {
        ok: false,
        error: '这条句子已经有用户数据（成绩 / 参与 / 收藏），不能删除。要让它不再出现请用「下架」。',
        data: { refs },
      },
      409,
    )
  }
  console.log(`[admin] 删除句子 id=${id}（无任何用户数据）`)
  const wxSearchMode = wxSearchAutoMode()
  if (wxSearchMode) {
    try {
      await pushWxSearchArticle(row, wxSearchMode, 3)
    } catch (err) {
      console.warn(`[admin] 搜一搜删除同步失败 id=${id}：` + (err as Error).message)
    }
  }
  return c.json({ ok: true, data: { id, refs } }, 200)
})

/**
 * ⭐ 批量把已上线金句同步到微信搜一搜「内容接入」（PRD §7.11c）。
 *
 * 默认只读报告（apply=false，不调微信）；显式 apply=true 才推。
 * 环境变量 WX_SEARCH_PUSH_MODE 只控制管理端写入时的**自动增量**，与本接口无关。
 * ⚠️ 需先获得微信内容接入资格；未获资格时接口回 502 + 可读说明（108003）。
 */
const adminWxSearchSyncRoute = createRoute({
  method: 'post',
  path: '/wx-search/sync',
  tags: ['内容管理'],
  summary: '把已上线公开句页同步到微信搜一搜内容接入（默认 dry-run）',
  security: [{ adminToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z
            .object({
              mode: z.enum(['test', 'live']).optional(),
              apply: z.boolean().optional(),
              ids: z.array(z.string().min(1)).min(1).max(1000).optional(),
              limit: z.number().int().min(1).max(1000).optional(),
            })
            .optional(),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              mode: z.enum(['test', 'live']),
              dataset: z.enum(['wxsearch_testcpdata', 'wxsearch_cpdata']),
              total: z.number().int(),
              applied: z.boolean(),
              pushed: z.number().int(),
              batches: z.number().int(),
              batchSize: z.number().int(),
            }),
          }),
        },
      },
      description: '成功（apply=false 时不调用微信）',
    },
    400: errorResponse('参数不合法'),
    502: errorResponse('微信搜一搜接口失败（如 108003 未获内容接入资格 / 审核未通过）'),
  },
})

adminRoutes.openapi(adminWxSearchSyncRoute, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    mode?: unknown
    apply?: unknown
    ids?: unknown
    limit?: unknown
  } | null
  if (body === null || typeof body !== 'object') {
    return c.json({ ok: false as const, error: '请求体必须是 JSON 对象' }, 400)
  }
  if (body.mode !== undefined && body.mode !== 'test' && body.mode !== 'live') {
    return c.json({ ok: false as const, error: 'mode 只能是 test 或 live' }, 400)
  }
  if (body.apply !== undefined && typeof body.apply !== 'boolean') {
    return c.json({ ok: false as const, error: 'apply 必须是布尔值' }, 400)
  }
  if (
    body.ids !== undefined &&
    (!Array.isArray(body.ids) ||
      body.ids.length === 0 ||
      body.ids.length > 1000 ||
      body.ids.some((v) => typeof v !== 'string' || v.trim() === ''))
  ) {
    return c.json({ ok: false as const, error: 'ids 必须是 1–1000 个非空字符串' }, 400)
  }
  if (
    body.limit !== undefined &&
    (!Number.isInteger(body.limit) || (body.limit as number) < 1 || (body.limit as number) > 1000)
  ) {
    return c.json({ ok: false as const, error: 'limit 必须是 1–1000 的整数' }, 400)
  }
  try {
    const result = await syncWxSearchArticles({
      mode: body.mode === 'live' ? 'live' : 'test',
      apply: body.apply === true,
      ...(body.ids !== undefined ? { ids: (body.ids as string[]).map((v) => v.trim()) } : {}),
      ...(body.limit !== undefined ? { limit: body.limit as number } : {}),
    })
    return c.json({ ok: true as const, data: result }, 200)
  } catch (err) {
    return c.json({ ok: false as const, error: (err as Error).message }, 502)
  }
})

/**
 * ⭐⭐ **上传逐词时间戳**（+ 可选包络）—— 管理台生成完标准音后调它。
 *
 * ⚠️⚠️ 为什么需要它（用户 2026-12-05 / 2026-12-08 两次报的同一件事）：
 *    TTS 的对齐数据**只在合成那一刻存在**，音频传进对象存储之后就拿不回来了。
 *    不传 ⇒ 云端详情接口 `audio.timing` 没有 items ⇒ 真机逐词高亮只能"按时长估算"。
 *    ⚠️ 包络（`levels`）**不靠这条**：它由服务端在收音频时自己算
 *      （见 services/audio-envelope.ts），管理台只管送 items，见下面 saveArticleTiming 的合并规则。
 * ⚠️ 老数据 / 别的生成方式可能还留着 `content/audio/<id>.json`，
 *    详情接口读不到列时仍会回退到那份文件（见 routes/article.ts）。
 */
const adminTimingRoute = createRoute({
  method: 'post',
  path: '/articles/{id}/timing',
  tags: ['内容管理'],
  summary: '上传这一句的逐词时间戳 / 响度包络（JSON）',
  security: [{ adminToken: [] }],
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: {
        'application/json': {
          schema: z.object({
            /** ⭐ 写进哪个音色的那条记录（TTS 引擎音色 id） */
            voice: z.string(),
            items: z.array(z.object({ startMs: z.number(), endMs: z.number() })),
            frameMs: z.number().optional(),
            levels: z.array(z.number()).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { 'application/json': { schema: AdminAudioUploadResponseSchema } }, description: '成功' },
    400: errorResponse('items 为空 / 时间戳非法'),
  },
})

adminRoutes.openapi(adminTimingRoute, async (c) => {
  const id = c.req.param('id')
  const body = c.req.valid('json')
  /**
   * ⚠️ 合法性**只在 `saveArticleTiming` 里判一次**（`normalizeTiming` 是唯一规则）——
   *    这里再过滤一遍会分叉：零长度的词（引擎偶发）这一层丢掉，入库后就少一个，
   *    客户端发现条数对不上会整句退回等分估算（实测踩到）。
   */
  const voice = String((body as { voice?: unknown }).voice ?? '').trim()
  if (!voiceOf(voice)) return c.json({ ok: false, error: 'voice 未知：' + voice }, 400)
  const record = await saveAudioTiming(id, voice, body)
  const timing = record?.timing ?? null
  if (!timing || timing.items.length === 0) {
    return c.json({ ok: false, error: 'items 为空（至少一条合法时间戳）' }, 400)
  }
  console.log(`[admin] 时间戳已入库 id=${id} voice=${voice}（${timing.items.length} 词 / ${timing.levels?.length ?? 0} 帧）`)
  return c.json(
    {
      ok: true,
      data: { id, voice, audioKey: 'articles.audios[].timing', bytes: timing.items.length },
      readBack: timing.items.length,
      readError: '',
    } as never,
    200,
  )
})

/**
 * ⭐⭐ 上传**标准音** → 写对象存储 → 把 `standard_audio` 记到那一行。
 *
 * ⚠️ 这是"音频只有一个住址"关键的一步：mp3 由 admin 在本机生成，
 *    然后经这里进对象存储；服务端读音频只认 `standard_audio` 这一列
 *    （`fileIdOf(audioKeyOf(id))`），不再依赖仓库里的 `content/audio/`。
 * ⚠️ 语音格式由客户端保证（24kHz 单声道 mp3，与原来 pipeline 转码后的产物一致）——
 *    服务端**不做转码**（那需要 ffmpeg，而运行镜像里虽然有，但转码是内容生产的事，
 *    不该塞进一条接收接口）。
 */
const adminAudioRoute = createRoute({
  method: 'post',
  path: '/articles/{id}/audio',
  tags: ['内容管理'],
  summary: '上传标准音 → 写对象存储 → 记到那一行',
  security: [{ adminToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminAudioUploadResponseSchema } },
      description: '成功',
    },
    400: errorResponse('缺文件 / 不是 multipart'),
    404: errorResponse('句子不存在'),
    413: errorResponse('音频太大'),
    500: errorResponse('写对象存储失败'),
  },
})

adminRoutes.openapi(adminAudioRoute, async (c) => {
  const id = c.req.param('id')
  const [row] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, id)).limit(1)
  if (!row) return c.json({ ok: false, error: '句子不存在（先写入句子再传音频）' }, 404)

  let form: FormData
  try {
    form = await c.req.formData()
  } catch {
    return c.json({ ok: false, error: '请求体不是 multipart/form-data' }, 400)
  }
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ ok: false, error: '缺少 file 字段' }, 400)
  /**
   * ⭐ 音色（TTS 引擎音色 id）。`accent` 只是**一个版本的兼容别名**（us→Betty / uk→Eric）。
   * ⚠️ 认不出的**拒收**而不是猜 —— 猜错会把英音写成美音，而且没有任何报错。
   */
  const rawVoice = String(form.get('voice') ?? '').trim()
  const accentAlias = String(form.get('accent') ?? '').trim().toLowerCase()
  const voice = rawVoice || (accentAlias === 'uk' ? 'Eric_v3.1' : accentAlias === 'us' ? 'Betty_v3.1' : '')
  if (!voice || !voiceOf(voice)) {
    return c.json({ ok: false, error: `voice 未知（拿到 ${rawVoice || accentAlias || '(空)'}）` }, 400)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  /**
   * ⚠️ 格式由客户端保证（24kHz 单声道 mp3，与原来 pipeline 转码后的产物一致）——
   *    服务端**不做转码**：转码是内容生产的事，不该塞进一条接收接口。
   *    这里只挡"空文件"和"明显误传"（一条标准音正常是几十 KB）。
   */
  if (bytes.byteLength === 0) return c.json({ ok: false, error: '音频是空的' }, 400)
  const MAX_BYTES = 5 * 1024 * 1024
  if (bytes.byteLength > MAX_BYTES) {
    return c.json({ ok: false, error: `音频太大（${bytes.byteLength} 字节，上限 ${MAX_BYTES}）` }, 413)
  }

  try {
    // ⚠️ 写对象存储 + 记 audios 都归 services/standard-audio.ts（唯一写入方）
    const { audioKey } = await storeStandardAudio(id, bytes, voice)
    console.log(`[admin] 标准音已上传 id=${id} voice=${voice}（${bytes.byteLength} 字节 → ${audioKey}）`)
    /**
     * ⭐⭐ **响度包络就在这一刻算**（用户 2026-12-08：新句子没有声音响度的节奏）。
     *    ⚠️ 放在这里而不是"等谁跑脚本"：音频只有这一个入口，进来就带着包络，
     *      管理台批量新增 / 单句重生成 / 将来别的写入方都自动覆盖到。
     *    ⚠️ 只跟**会被播放的那条**音频走（美音优先）—— `writeEnvelopeFromAudio` 自己判；
     *      传英音时跳过，不会把美音的包络覆盖掉。
     *    ⚠️ **失败不许影响上传**：音频本身是好的，缺包络只是渐变光退回呼吸动画。
     */
    try {
      const frames = await writeEnvelopeForVoice(id, voice, bytes)
      if (frames > 0) console.log(`[admin] 响度包络已入库 id=${id} voice=${voice}（${frames} 帧）`)
    } catch (err) {
      console.warn('[admin] 响度包络没算出来（音频已存好，端侧会退回呼吸动画）：' + (err as Error).message)
    }
    return c.json({ ok: true, data: { id, voice, audioKey, bytes: bytes.byteLength } }, 200)
  } catch (err) {
    console.error('[admin] 标准音写入失败：' + (err as Error).message)
    return c.json({ ok: false, error: '标准音写入失败：' + (err as Error).message }, 500)
  }
})

/**
 * ⭐ **重算这一句的响度包络**（从**已经存在**的标准音）。
 *
 * 为什么有这条：包络是派生数据，而历史句子（管理台新增、音频传过但从没算过包络的）
 * 不会自己补 —— 现在收音频时会算，但那只覆盖**以后**的音频。
 * ⇒ 回填脚本（`tools/backfill-envelopes.mjs`）逐句调这条，从对象存储重算。
 * ⇒ 它同时是"包络坏了 / 被写没了"的修复入口（幂等，跑几遍都一样）。
 *
 * ⚠️ 口音口径与播放一致：**美音优先，没有美音才是英音**（`audioAccentOf`）——
 *    重算英音会把美音的包络覆盖掉，而端侧播的仍是美音。
 */
const adminEnvelopeRoute = createRoute({
  method: 'post',
  path: '/articles/{id}/envelope',
  tags: ['内容管理'],
  summary: '从已有标准音重算响度包络（回填 / 修复）',
  security: [{ adminToken: [] }],
  request: {
    params: z.object({ id: z.string() }),
    /**
     * ⭐ 不传就用这一句**会被播放的那条**（用户音色 → 默认音色 → 任意一条）：
     *    回填脚本只管"把这条音频的包络补上"，不用关心口音。
     */
    query: z.object({ voice: z.string().optional() }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminEnvelopeResponseSchema } },
      description: '成功（返回写进去的帧数）',
    },
    400: errorResponse('这一句还没有标准音 / 音频解不开'),
    404: errorResponse('句子不存在'),
  },
})

adminRoutes.openapi(adminEnvelopeRoute, async (c) => {
  const id = c.req.param('id')
  const [row] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, id)).limit(1)
  if (!row) return c.json({ ok: false, error: '句子不存在' }, 404)

  const [rowFull] = await db
    .select({ id: articles.id, lang: articles.lang, audios: articles.audios })
    .from(articles)
    .where(eq(articles.id, id))
    .limit(1)
  const records = audiosOf(rowFull?.audios)
  const wanted = String(c.req.query('voice') ?? '').trim()
  const record = wanted ? records.find((r) => r.voice === wanted) : pickAudio(records, null, rowFull?.lang ?? DEFAULT_LANG)
  if (!record) return c.json({ ok: false, error: '这一句还没有标准音（先传音频再算包络）' }, 400)
  const voice = record.voice

  try {
    const frames = await writeEnvelopeForVoice(id, voice)
    if (frames === 0) return c.json({ ok: false, error: '音频解不出包络（空文件 / 格式不认）' }, 400)
    console.log(`[admin] 响度包络已重算 id=${id} voice=${voice}（${frames} 帧）`)
    return c.json({ ok: true, data: { id, voice, frameMs: ENVELOPE_FRAME_MS, frames } } as never, 200)
  } catch (err) {
    console.error('[admin] 响度包络重算失败：' + (err as Error).message)
    return c.json({ ok: false, error: '响度包络重算失败：' + (err as Error).message }, 400)
  }
})

/**
 * ⭐⭐ **参与记录回填 / 对账**（一次性的运维动作，用户 2026-12-08）。
 *
 * 用途：口径变更后（例如「出分即算数」），历史 submissions 需要重新投影到
 * `participations`。正常情况下**不需要**调它 —— 出分时已经同步；
 * 它只用于"改了聚合口径"或"怀疑漂移"的一次性修复。
 *
 * ⚠️ 语义：`rebuildParticipations()` 会按 `submissions` 里 `status='scored'` 的
 *    (user, article) 重算派生列并写回；**不删已有状态列**（薄弱词 / 录音指针）。
 * ⚠️ 幂等：重复调用结果相同。
 */
const adminParticipationsRebuildRoute = createRoute({
  method: 'post',
  path: '/participations/rebuild',
  tags: ['管理'],
  summary: '按 submissions 重算参与记录（运维/回填，幂等）',
  request: { body: { content: { 'application/json': { schema: z.object({}).optional() } } } },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              computed: z.number().int(),
              rows: z.number().int(),
              orphans: z.number().int(),
              mismatches: z.number().int(),
            }),
          }),
        },
      },
      description: '成功',
    },
    503: errorResponse('未配置 ADMIN_TOKEN'),
    401: errorResponse('ADMIN_TOKEN 不正确'),
  },
})

adminRoutes.openapi(adminParticipationsRebuildRoute, async (c) => {
  const r = await rebuildParticipations()
  return c.json(
    {
      ok: true as const,
      data: {
        computed: r.computed,
        rows: r.rows,
        orphans: r.orphans,
        mismatches: r.mismatches.length,
      },
    },
    200,
  )
})

/**
 * ⭐⭐ **历史时间修复**（用户 2026-12-08：连战日历/🔥 仍然不对）。
 *
 * 背景：云库 MySQL 的 SYSTEM 时区是 +08，而历史行的时间列用的是
 * `DATETIME DEFAULT CURRENT_TIMESTAMP(3)` ⇒ 写进去的是北京时间墙上时间，
 * 服务端按 UTC 读 ⇒ **整体偏 +8h**。连接层已改成 `SET time_zone='+00:00'`
 * （`db/index.ts` 的 `pinUtcSession`，新数据从此正确），但**历史行不会自己变**。
 *
 * 本接口做三件事（⚠️ 幂等，`apply=false` 只报告）：
 *   ① 把**偏了的那批** `submissions.created_at` 减 8h ——
 *      判据不是时间戳本身（无法区分修复前后），而是与 `scored_at` 对比：
 *      `scored_at` 由 JS 写入（正确 UTC），正常应满足 `created_at <= scored_at`；
 *      偏了的那批会表现为 `created_at > scored_at + 1h`。
 *   ② 按修好的提交日期**重算每个用户的连战状态**（streak_days / streak_best / last_read_date）；
 *   ③ 重算参与记录的派生列（first_at / last_at）。
 */
const adminRepairTimesRoute = createRoute({
  method: 'post',
  path: '/db/repair-times',
  tags: ['管理'],
  summary: '修复历史时间偏移（+8h）并重算连战 / 参与记录',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({ apply: z.boolean().optional() }).optional(),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              applied: z.boolean(),
              shifted: z.number().int(),
              samples: z.array(
                z.object({
                  id: z.string(),
                  createdAt: z.string(),
                  scoredAt: z.string().nullable(),
                }),
              ),
              streakUsers: z.number().int(),
              participations: z.object({
                computed: z.number().int(),
                rows: z.number().int(),
                orphans: z.number().int(),
                mismatches: z.number().int(),
              }),
            }),
          }),
        },
      },
      description: '成功',
    },
    503: errorResponse('未配置 ADMIN_TOKEN'),
    401: errorResponse('ADMIN_TOKEN 不正确'),
  },
})

adminRoutes.openapi(adminRepairTimesRoute, async (c) => {
  const body = (c.req.valid('json') ?? {}) as { apply?: boolean }
  const apply = body.apply === true

  /**
   * ① 找出"被写偏"的提交：created_at 比 scored_at 还晚 1 小时以上。
   * ⚠️ 用 drizzle 的条件构造（不是裸 db.execute）：裸执行返回的 [rows, fields] 形状
   *    在不同驱动下不一致，算出来的计数会静默变 0（这个接口第一版就是这么错的）。
   */
  const inverted = and(
    isNotNull(submissions.scoredAt),
    gt(submissions.createdAt, sql`DATE_ADD(${submissions.scoredAt}, INTERVAL 1 HOUR)`),
  )
  const [countRow] = await db
    .select({ n: count() })
    .from(submissions)
    .where(inverted)
  const shifted = Number(countRow?.n ?? 0)
  if (apply && shifted > 0) {
    await db
      .update(submissions)
      .set({ createdAt: sql`DATE_SUB(${submissions.createdAt}, INTERVAL 8 HOUR)` })
      .where(inverted)
  }
  /** 诊断样本：latest 几条的 created_at / scored_at 原样（带日期格式，方便人眼看） */
  const samples = await db
    .select({
      id: submissions.id,
      createdAt: sql<string>`DATE_FORMAT(${submissions.createdAt}, '%Y-%m-%d %H:%i:%s')`,
      scoredAt: sql<string | null>`DATE_FORMAT(${submissions.scoredAt}, '%Y-%m-%d %H:%i:%s')`,
    })
    .from(submissions)
    .orderBy(desc(submissions.createdAt))
    .limit(4)

  /** ② 重算连战状态：按"每个用户有分的提交日期"重放 applyRead */
  let streakUsers = 0
  const allUsers = await db.select({ id: users.id }).from(users)
  for (const u of allUsers) {
    const rows = await db
      .select({ createdAt: submissions.createdAt })
      .from(submissions)
      .where(and(eq(submissions.userId, u.id), eq(submissions.status, 'scored')))
    if (rows.length === 0) continue
    const days = [...new Set(rows.map((r) => dayKey(r.createdAt)))].sort()
    let state = { streakDays: 0, streakBest: 0, lastReadDate: null as string | null }
    for (const d of days) {
      const out = applyRead(state, d)
      const next = {
        streakDays: out.streakDays,
        streakBest: Math.max(state.streakBest, out.streakBest),
        lastReadDate: out.lastReadDate,
      }
      state = next
    }
    if (apply) {
      await db
        .update(users)
        .set({
          streakDays: state.streakDays,
          streakBest: state.streakBest,
          lastReadDate: state.lastReadDate,
        })
        .where(eq(users.id, u.id))
    }
    streakUsers++
  }

  /** ③ 参与记录的派生列（first_at / last_at / attempts / best）跟着重算 */
  const r = await rebuildParticipations()
  return c.json(
    {
      ok: true as const,
      data: {
        applied: apply,
        shifted,
        samples,
        streakUsers,
        participations: {
          computed: r.computed,
          rows: r.rows,
          orphans: r.orphans,
          mismatches: r.mismatches.length,
        },
      },
    },
    200,
  )
})

/**
 * ⭐⭐ 上传**句子封面**（本地生产机下载好的 full + thumb 两档图）。
 *
 * 链路：本地 Pixabay/Pexels 下载 → 这里收字节 → 对象存储 → 写 `articles.cover`。
 * ⚠️ 服务端**不抓图、不转码**：抓图与选图是内容生产的事，运行环境不该有外网图库依赖。
 */
const adminCoverRoute = createRoute({
  method: 'post',
  path: '/articles/{id}/cover',
  tags: ['内容管理'],
  summary: '上传封面（full + thumb）→ 写对象存储 → 记 cover',
  security: [{ adminToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminCoverUploadResponseSchema } },
      description: '成功',
    },
    400: errorResponse('缺文件 / meta 不合法 / 不是 multipart'),
    404: errorResponse('句子不存在'),
    413: errorResponse('图片太大'),
    500: errorResponse('写对象存储失败'),
  },
})

adminRoutes.openapi(adminCoverRoute, async (c) => {
  const id = c.req.param('id')
  const [row] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, id)).limit(1)
  if (!row) return c.json({ ok: false, error: '句子不存在（先写入句子再传封面）' }, 404)

  let form: FormData
  try {
    form = await c.req.formData()
  } catch {
    return c.json({ ok: false, error: '请求体不是 multipart/form-data' }, 400)
  }
  const full = form.get('full')
  const thumb = form.get('thumb')
  if (!(full instanceof File) || !(thumb instanceof File)) {
    return c.json({ ok: false, error: '缺少 full / thumb 字段' }, 400)
  }

  let meta: Record<string, unknown>
  try {
    meta = JSON.parse(String(form.get('meta') ?? '')) as Record<string, unknown>
  } catch {
    return c.json({ ok: false, error: 'meta 不是合法 JSON' }, 400)
  }
  const source = String(meta.source ?? '')
  if (source !== 'pixabay' && source !== 'pexels' && source !== 'manual') {
    return c.json({ ok: false, error: 'meta.source 必须是 pixabay / pexels / manual' }, 400)
  }
  const width = Number(meta.width)
  const height = Number(meta.height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return c.json({ ok: false, error: 'meta.width / meta.height 不合法' }, 400)
  }

  const fullBytes = new Uint8Array(await full.arrayBuffer())
  const thumbBytes = new Uint8Array(await thumb.arrayBuffer())
  if (fullBytes.byteLength === 0 || thumbBytes.byteLength === 0) {
    return c.json({ ok: false, error: '图片是空的' }, 400)
  }
  const MAX_FULL = 12 * 1024 * 1024
  const MAX_THUMB = 3 * 1024 * 1024
  if (fullBytes.byteLength > MAX_FULL || thumbBytes.byteLength > MAX_THUMB) {
    return c.json({ ok: false, error: `图片太大（full ${fullBytes.byteLength} / thumb ${thumbBytes.byteLength}）` }, 413)
  }

  try {
    const record = await storeCover(id, fullBytes, thumbBytes, {
      source,
      width: Math.round(width),
      height: Math.round(height),
      color: String(meta.color ?? ''),
      alt: String(meta.alt ?? ''),
      pageUrl: String(meta.pageUrl ?? ''),
      photographer: {
        name: String((meta.photographer as Record<string, unknown> | undefined)?.name ?? ''),
        url: String((meta.photographer as Record<string, unknown> | undefined)?.url ?? ''),
      },
      license: String(meta.license ?? ''),
      query: String(meta.query ?? ''),
    })
    console.log(`[admin] 封面已上传 id=${id}（full ${fullBytes.byteLength} / thumb ${thumbBytes.byteLength} 字节）`)
    const cover = coverViewOf(record)
    if (!cover) return c.json({ ok: false, error: '封面记录不完整' }, 500)
    return c.json({ ok: true as const, data: { id, cover } }, 200)
  } catch (err) {
    console.error('[admin] 封面写入失败：' + (err as Error).message)
    return c.json({ ok: false, error: '写对象存储失败：' + (err as Error).message }, 500)
  }
})

/**
 * ⭐ **推荐权重配置管理**（prd §7.1c）。
 *
 * 权重存 `playlist_weight_boosts`，这里是唯一写入口；jupin skill 的 `weights.sh`
 * 和任何管理客户端都走这三个接口，不再改代码 / 发版。
 * - `global`：`date` 不传 / null；
 * - `daily`：`date` 必须是北京时间 `YYYY-MM-DD`；
 * - 同日同句若同时有 global 和 daily，推荐读取时取较大值（见 playlist-weights.ts）。
 */
const adminPlaylistWeightListRoute = createRoute({
  method: 'get',
  path: '/playlist-weights',
  tags: ['内容管理'],
  summary: '查询推荐权重配置（可按 scope / date / articleId 过滤）',
  security: [{ adminToken: [] }],
  request: { query: AdminPlaylistWeightListQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminPlaylistWeightListResponseSchema } },
      description: '成功',
    },
    400: errorResponse('scope / date / articleId 不合法'),
  },
})

adminRoutes.openapi(adminPlaylistWeightListRoute, async (c) => {
  const q = c.req.valid('query')
  const date = String(q.date ?? '').trim()
  if (q.scope === 'global' && date !== '') {
    return c.json({ ok: false, error: 'global 查询不能带 date' }, 400)
  }
  if (date !== '' && !isValidDay(date)) {
    return c.json({ ok: false, error: 'date 必须是合法的 YYYY-MM-DD（北京时间）' }, 400)
  }
  const items = await listPlaylistWeights({
    scope: q.scope,
    date: date === '' ? undefined : date,
    articleId: q.articleId?.trim() || undefined,
  })
  return c.json({ ok: true as const, data: { items } }, 200)
})

const adminPlaylistWeightPutRoute = createRoute({
  method: 'put',
  path: '/playlist-weights',
  tags: ['内容管理'],
  summary: '新增 / 修改推荐权重配置（按 scope + date + articleId upsert）',
  security: [{ adminToken: [] }],
  request: {
    body: {
      content: {
        'application/json': { schema: AdminPlaylistWeightWriteBodySchema },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminPlaylistWeightWriteResponseSchema } },
      description: '成功',
    },
    400: errorResponse('scope / date / boost 不合法'),
    404: errorResponse('句子不存在'),
  },
})

adminRoutes.openapi(adminPlaylistWeightPutRoute, async (c) => {
  const body = c.req.valid('json')
  const articleId = String(body.articleId ?? '').trim()
  if (!articleId) return c.json({ ok: false, error: 'articleId 不能为空' }, 400)
  if (!Number.isFinite(body.boost) || body.boost <= 0) {
    return c.json({ ok: false, error: 'boost 必须是大于 0 的数字' }, 400)
  }
  const parsed = normalizePlaylistWeightDate(body.scope, body.date)
  if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400)
  const row = await upsertPlaylistWeight({
    scope: body.scope,
    day: parsed.day,
    articleId,
    boost: body.boost,
  })
  if (!row) return c.json({ ok: false, error: '句子不存在：' + articleId }, 404)
  return c.json({ ok: true as const, data: row }, 200)
})

const adminPlaylistWeightDeleteRoute = createRoute({
  method: 'delete',
  path: '/playlist-weights',
  tags: ['内容管理'],
  summary: '删除一条推荐权重配置（scope + date + articleId）',
  security: [{ adminToken: [] }],
  request: { query: AdminPlaylistWeightDeleteQuerySchema },
  responses: {
    200: {
      content: { 'application/json': { schema: AdminPlaylistWeightDeleteResponseSchema } },
      description: '成功',
    },
    400: errorResponse('scope / date / articleId 不合法'),
  },
})

adminRoutes.openapi(adminPlaylistWeightDeleteRoute, async (c) => {
  const q = c.req.valid('query')
  const articleId = String(q.articleId ?? '').trim()
  if (!articleId) return c.json({ ok: false, error: 'articleId 不能为空' }, 400)
  const parsed = normalizePlaylistWeightDate(q.scope, q.date)
  if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400)
  const deleted = await deletePlaylistWeight({ scope: q.scope, day: parsed.day, articleId })
  return c.json(
    {
      ok: true as const,
      data: {
        scope: q.scope,
        date: parsed.day === '' ? null : parsed.day,
        articleId,
        deleted,
      },
    },
    200,
  )
})

/**
 * ⭐ **激励视频失败分布**（prd §7.7）—— 最近 N 小时按分类 / 错误码聚合。
 * `byCategory` 里 `fault=false` 是正常波动（无合适广告），`fault=true` 是需要有人看的故障
 * （广告位审核 / 驳回 / 封禁 / 关闭、参数或单元无效、服务异常、未知）。
 * 数据来自端侧上报（`POST /api/user/ad-events`），用来发现「用户一直点、但广告位坏了」。
 */
const adminAdErrorSummaryRoute = createRoute({
  method: 'get',
  path: '/ad-events/summary',
  tags: ['内容管理'],
  summary: '最近 N 小时激励视频失败分布（正常波动 vs 故障）',
  security: [{ adminToken: [] }],
  request: {
    query: z.object({ hours: z.string().optional() }),
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              hours: z.number(),
              total: z.number(),
              byCategory: z.array(
                z.object({
                  category: z.string(),
                  count: z.number(),
                  fault: z.boolean(),
                }),
              ),
              byCode: z.array(
                z.object({
                  errCode: z.number().nullable(),
                  count: z.number(),
                }),
              ),
            }),
          }),
        },
      },
      description: '成功',
    },
  },
})

adminRoutes.openapi(adminAdErrorSummaryRoute, async (c) => {
  const raw = Number(c.req.query('hours'))
  const hours = Number.isFinite(raw) && raw > 0 ? raw : 24
  return c.json({ ok: true as const, data: await summarizeAdErrors(hours) }, 200)
})
