import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { cleanVocabWord } from '@jushuo/shared'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  VocabListResponseSchema,
  VocabMasterResponseSchema,
  VocabRemoveResponseSchema,
  VocabReviewResultSchema,
  VocabReviewSessionResponseSchema,
  VocabStatusResponseSchema,
  VocabSummaryResponseSchema,
  VocabToggleResponseSchema,
  errorResponse,
} from '../openapi/schemas'
import {
  VocabInvalidWordError,
  VocabUnknownWordError,
  addVocabWord,
  listVocab,
  removeVocabWord,
  reviewSession,
  reviewVocabWord,
  setVocabMastered,
  vocabStatus,
  vocabSummary,
} from '../services/vocab'

/**
 * ⭐⭐ **我的生词本**（`/api/user/vocab/*`，prd §7.12）—— 全部要身份。
 *
 * 和收藏同一个结构：**收词是个幂等开关**（`(user_id, word)` 唯一），
 * 列表是"我的东西"，复习的答案与饼干**由服务端判**（不信端侧传的 correct）。
 *
 * ⚠️ 鉴权由 index.ts 的 `app.use('/api/user/*', authMiddleware)` 兜住，
 *    但每条仍要写 `security`（文档与运行时必须一致，api-contract-guard 在钉）。
 * ⚠️ 路径顺序：`/summary`、`/status`、`/review` 必须能先被匹配到；
 *    当前没有 `GET /:word`，所以不会与它们冲突（只有 `DELETE /:word`）。
 */
export const vocabRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/* ------------------------------------------------------------------ */
/* 读                                                                  */
/* ------------------------------------------------------------------ */

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['我的'],
  summary: '我的生词本',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: VocabListResponseSchema } },
      description: '成功（到期 → 以后到期 → 已掌握）',
    },
  },
})

vocabRoutes.openapi(listRoute, async (c) => {
  const data = await listVocab(c.get('userId'))
  return c.json({ ok: true as const, data }, 200)
})

const summaryRoute = createRoute({
  method: 'get',
  path: '/summary',
  tags: ['我的'],
  summary: '生词本汇总（用户面板红点用）',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: VocabSummaryResponseSchema } },
      description: '成功',
    },
  },
})

vocabRoutes.openapi(summaryRoute, async (c) => {
  const data = await vocabSummary(c.get('userId'))
  return c.json({ ok: true as const, data }, 200)
})

const statusRoute = createRoute({
  method: 'get',
  path: '/status',
  tags: ['我的'],
  summary: '这个词在不在我的生词本里',
  security: [{ userToken: [] }],
  request: { query: z.object({ word: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabStatusResponseSchema } },
      description: '成功（词形不合法时 added/mastered 都是 false）',
    },
  },
})

vocabRoutes.openapi(statusRoute, async (c) => {
  const data = await vocabStatus(c.get('userId'), c.req.query('word') ?? '')
  return c.json({ ok: true as const, data }, 200)
})

/* ------------------------------------------------------------------ */
/* 写：加入 / 移出 / 已掌握                                            */
/* ------------------------------------------------------------------ */

const addRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['我的'],
  summary: '加入生词本（幂等）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            word: z.string(),
            /** 词卡所在句子：有道失败时用它正文词表兜底（不进生词本） */
            articleId: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabToggleResponseSchema } },
      description: '成功（added=false = 已经在里面了）',
    },
    400: errorResponse('词形不合法'),
    404: errorResponse('词典里没有这个词（没有释义的卡没法复习）'),
  },
})

vocabRoutes.openapi(addRoute, async (c) => {
  const body = c.req.valid('json')
  try {
    const data = await addVocabWord(c.get('userId'), body.word, {
      ...(body.articleId ? { articleId: body.articleId } : {}),
    })
    return c.json({ ok: true as const, data }, 200)
  } catch (err) {
    if (err instanceof VocabInvalidWordError) {
      return c.json({ ok: false as const, error: err.message, code: 'INVALID_REQUEST' }, 400)
    }
    if (err instanceof VocabUnknownWordError) {
      return c.json({ ok: false as const, error: err.message, code: 'WORD_UNKNOWN' }, 404)
    }
    throw err
  }
})

const removeRoute = createRoute({
  method: 'delete',
  path: '/:word',
  tags: ['我的'],
  summary: '移出生词本（幂等）',
  security: [{ userToken: [] }],
  request: { params: z.object({ word: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabRemoveResponseSchema } },
      description: '成功（removed=false = 本来就不在里面）',
    },
    400: errorResponse('词形不合法'),
  },
})

vocabRoutes.openapi(removeRoute, async (c) => {
  const raw = c.req.param('word')
  const word = cleanVocabWord(raw)
  if (!word) {
    return c.json({ ok: false as const, error: '词形不合法', code: 'INVALID_REQUEST' }, 400)
  }
  const removed = await removeVocabWord(c.get('userId'), word)
  return c.json({ ok: true as const, data: { word, removed } }, 200)
})

const masterRoute = createRoute({
  method: 'post',
  path: '/:word/master',
  tags: ['我的'],
  summary: '标记 / 取消「已掌握」',
  security: [{ userToken: [] }],
  request: {
    params: z.object({ word: z.string() }),
    body: {
      content: {
        'application/json': { schema: z.object({ mastered: z.boolean() }) },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabMasterResponseSchema } },
      description: '成功（取消掌握会把到期时间拉回现在）',
    },
    400: errorResponse('词形不合法'),
    404: errorResponse('这个词不在生词本里'),
  },
})

vocabRoutes.openapi(masterRoute, async (c) => {
  const raw = c.req.param('word')
  const word = cleanVocabWord(raw)
  if (!word) {
    return c.json({ ok: false as const, error: '词形不合法', code: 'INVALID_REQUEST' }, 400)
  }
  const body = c.req.valid('json')
  const found = await setVocabMastered(c.get('userId'), word, body.mastered)
  if (!found) {
    return c.json({ ok: false as const, error: '这个词不在生词本里', code: 'NOT_FOUND' }, 404)
  }
  return c.json({ ok: true as const, data: { word, mastered: body.mastered } }, 200)
})

/* ------------------------------------------------------------------ */
/* 复习                                                                */
/* ------------------------------------------------------------------ */

const sessionRoute = createRoute({
  method: 'get',
  path: '/review',
  tags: ['我的'],
  summary: '取一次复习会话（到期卡 / 随便复习）',
  security: [{ userToken: [] }],
  request: {
    query: z.object({
      /** due = 到期（发饼干）；extra = 随便复习（不发） */
      mode: z.enum(['due', 'extra']).optional(),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabReviewSessionResponseSchema } },
      description: '成功（cards 为空 = 今天没有到期的词）',
    },
  },
})

vocabRoutes.openapi(sessionRoute, async (c) => {
  const mode = c.req.valid('query').mode ?? 'due'
  const data = await reviewSession(c.get('userId'), mode)
  return c.json({ ok: true as const, data }, 200)
})

const reviewRoute = createRoute({
  method: 'post',
  path: '/:word/review',
  tags: ['我的'],
  summary: '提交一次复习答案',
  security: [{ userToken: [] }],
  request: {
    params: z.object({ word: z.string() }),
    body: {
      content: {
        'application/json': {
          schema: z.object({
            /** 用户选中的英文词 —— 对错由服务端比，端侧传 correct 不作数 */
            chosen: z.string(),
            /** 答题用时（毫秒）；只影响记忆曲线的质量分 */
            elapsedMs: z.number().int().nonnegative().optional(),
            /** 来自哪种会话（extra 不发饼干） */
            mode: z.enum(['due', 'extra']).optional(),
            /** ⭐ 端侧幂等键：同一张卡的所有重试复用同一个值 */
            attemptId: z.string().max(64).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabReviewResultSchema } },
      description: '成功（correct / reward / 下次到期时间都以服务端为准）',
    },
    400: errorResponse('词形或答案不合法'),
    404: errorResponse('这个词不在生词本里'),
  },
})

vocabRoutes.openapi(reviewRoute, async (c) => {
  const raw = c.req.param('word')
  const word = cleanVocabWord(raw)
  const body = c.req.valid('json')
  const chosen = cleanVocabWord(body.chosen)
  if (!word || !chosen) {
    return c.json({ ok: false as const, error: '词形或答案不合法', code: 'INVALID_REQUEST' }, 400)
  }
  const data = await reviewVocabWord(c.get('userId'), word, {
    chosen,
    elapsedMs: body.elapsedMs,
    mode: body.mode,
    attemptId: body.attemptId,
  })
  if (!data) {
    return c.json({ ok: false as const, error: '这个词不在生词本里', code: 'NOT_FOUND' }, 404)
  }
  return c.json({ ok: true as const, data }, 200)
})
