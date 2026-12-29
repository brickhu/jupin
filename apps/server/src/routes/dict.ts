import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { getConnInfo } from '@hono/node-server/conninfo'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { DictLookupResponseSchema, errorResponse } from '../openapi/schemas'
import { FixedWindowRateLimiter, resolveClientAddress } from '../lib/rate-limit'
import { lookupDictEntry, parseDictQuery } from '../services/dict'

/** 每个客户端地址的查词上限（固定 1 分钟窗口；缓存命中与未命中都计入） */
export const DICT_LOOKUP_LIMIT = 60
export const DICT_LOOKUP_WINDOW_MS = 60_000
const dictLookupLimiter = new FixedWindowRateLimiter(DICT_LOOKUP_LIMIT, DICT_LOOKUP_WINDOW_MS)

/**
 * ⭐ **词典**（`GET /api/dict/:word`）—— 公开接口，但它是**服务端唯一查词入口**。
 *
 * 为什么要从端上搬过来（原来小程序直连有道）：
 *   · 同一个词在不同手机上各拉一次，缓存也不共享；
 *   · 端上要配 request 合法域名、要跟着改解析；
 *   · 想给词卡加字段就得发新版本。
 *
 * 现在的取数顺序（见 services/dict.ts）：
 *   词库命中 → 有道 jsonapi 拉取并写库 → 查不到就回 `entry: null`。
 * ⚠️ 2026-12-14 用户定：**纯词典 API**，不收 `articleId`、不拿正文兜底。
 *
 * ⚠️ **公开**：没加入的人也能查词（和看句子一样，是只读内容）。
 *    所以这里不挂 `authMiddleware`，也不该在响应里出现任何用户数据。
 * ⚠️ `entry: null` 是正常结果（词典里没这个词），不是 404 ——
 *    端上据此说「词典里没有这个词」，而不是弹一个错误。
 * ⚠️⭐ 公开接口的防刷：词形先校验（≤64 字符、只允许英文词字符），
 *    再做按客户端地址的固定窗口限流（60 次/分钟；超限 429 + Retry-After）。
 *    同一词并发未命中在服务层单飞，5 分钟负缓存只缓存“确认查不到”，上游故障不缓存。
 */
export const dictRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const lookupRoute = createRoute({
  method: 'get',
  path: '/:word',
  tags: ['词典'],
  summary: '查一个词的词典信息',
  description:
    '先查我们的词库；未命中从有道 jsonapi 拉取并写库；有道查不到就返回 entry: null。',
  request: {
    params: z.object({ word: z.string() }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: DictLookupResponseSchema } },
      description: '成功（entry: null = 词典里没有这个词）',
    },
    400: errorResponse('词形不合法'),
    429: errorResponse('查词请求过于频繁（code=RATE_LIMITED，带 Retry-After 秒数）'),
  },
})

dictRoutes.openapi(lookupRoute, async (c) => {
  const raw = c.req.param('word')
  /**
   * ⚠️ 查词**不抛**（第三方失败已经在 service 里降级）——
   *    这里唯一可能"失败"的是词形为空（`/api/dict/%20`），回 400 让端上知道。
   */
  const word = parseDictQuery(raw)
  if (!word) {
    return c.json({ ok: false as const, error: '词形不合法', code: 'INVALID_REQUEST' }, 400)
  }
  let remoteAddress = ''
  try {
    remoteAddress = getConnInfo(c).remote.address ?? ''
  } catch {
    /* 非 Node 适配器 / 测试环境：回落到 X-Forwarded-For 或 unknown */
  }
  const clientKey = resolveClientAddress(remoteAddress, c.req.header('x-forwarded-for'))
  const gate = dictLookupLimiter.consume(clientKey)
  if (!gate.allowed) {
    c.header('Retry-After', String(gate.retryAfterSec))
    return c.json(
      {
        ok: false as const,
        error: '查词请求过于频繁，请稍后再试',
        code: 'RATE_LIMITED',
      },
      429,
    )
  }
  const entry = await lookupDictEntry(word)
  return c.json({ ok: true as const, data: { entry } }, 200)
})
