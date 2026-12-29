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
  VocabSessionSettleResponseSchema,
  VocabStatusResponseSchema,
  VocabSummaryResponseSchema,
  VocabToggleResponseSchema,
  errorResponse,
} from '../openapi/schemas'
import {
  VocabInvalidWordError,
  VocabReviewSessionError,
  VocabUnknownWordError,
  addVocabWord,
  listVocab,
  removeVocabWord,
  reviewSession,
  reviewVocabWord,
  settleVocabReviewSession,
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
          schema: z.object({ word: z.string() }),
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
    const data = await addVocabWord(c.get('userId'), body.word)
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
  summary: '取一次复习会话（已到期的未掌握词里 dueAt 最早的前 20 个，服务端签发场次）',
  security: [{ userToken: [] }],
  responses: {
    200: {
      content: { 'application/json': { schema: VocabReviewSessionResponseSchema } },
      description:
        '成功（cards 为空 = 没有到期的未掌握词 / 词典词条缺失）。sessionId 是服务端签发的场次，提交答案与结算都必须带它',
    },
  },
})

vocabRoutes.openapi(sessionRoute, async (c) => {
  const data = await reviewSession(c.get('userId'))
  return c.json({ ok: true as const, data }, 200)
})

/**
 * ⭐ **整场复习结束后的结算** —— 积分在这里**一次性下发**，不发饼干。
 *
 * ⚠️ 必须排在 `POST /:word/review` 之前：这两条都是 POST，
 *    虽然路径段数不同（`/review/settle` vs `/:word/review`），但先声明更稳。
 * ⚠️ 幂等：同一个 sessionId 重复调用返回上一次记的积分（端侧超时重试不会多发）。
 */
const settleRoute = createRoute({
  method: 'post',
  path: '/review/settle',
  tags: ['我的'],
  summary: '结算一场复习的积分（每个答对的词 2 分；完成后一次性下发，不发饼干）',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            /** 服务端在取卡响应里签发；提交答案与结算都用它 */
            sessionId: z.string().min(1).max(64),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabSessionSettleResponseSchema } },
      description: '成功（pointsEarned = 这一场答对的词数 × 2；0 = 全错 / 没题）',
    },
    400: errorResponse('sessionId 不合法'),
  },
})

vocabRoutes.openapi(settleRoute, async (c) => {
  const { sessionId } = c.req.valid('json')
  const data = await settleVocabReviewSession(c.get('userId'), sessionId)
  if (!data) {
    return c.json({ ok: false as const, error: 'sessionId 不合法', code: 'INVALID_REQUEST' }, 400)
  }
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
            /** ⭐ 端侧幂等键：同一张卡的所有重试复用同一个值 */
            attemptId: z.string().max(64).optional(),
            /** ⭐ 服务端签发的场次 id（整场复用；不在场次里的词 / 已答过的卡会被拒绝） */
            sessionId: z.string().min(1).max(64),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: VocabReviewResultSchema } },
      description: '成功（correct / 下次到期时间都以服务端为准；积分在整场结算时发）',
    },
    400: errorResponse('词形或答案不合法'),
    404: errorResponse('这个词不在生词本里'),
    409: errorResponse('场次无效 / 已过期 / 已结算 / 词已不在复习时间 / 卡片已答过 / 重试标识冲突'),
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
  let data
  try {
    data = await reviewVocabWord(c.get('userId'), word, {
      chosen,
      elapsedMs: body.elapsedMs,
      attemptId: body.attemptId,
      sessionId: body.sessionId,
    })
  } catch (err) {
    if (err instanceof VocabReviewSessionError) {
      return c.json({ ok: false as const, error: err.message, code: err.code }, 409)
    }
    throw err
  }
  if (!data) {
    return c.json({ ok: false as const, error: '这个词不在生词本里', code: 'NOT_FOUND' }, 404)
  }
  return c.json({ ok: true as const, data }, 200)
})
