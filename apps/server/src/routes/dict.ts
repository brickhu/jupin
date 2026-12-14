import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { DictLookupResponseSchema, errorResponse } from '../openapi/schemas'
import { lookupDictEntry } from '../services/dict'

/**
 * ⭐ **词典**（`GET /api/dict/:word`）—— 公开接口，但它是**服务端唯一查词入口**。
 *
 * 为什么要从端上搬过来（原来小程序直连有道）：
 *   · 同一个词在不同手机上各拉一次，缓存也不共享；
 *   · 端上要配 request 合法域名、要跟着改解析；
 *   · 想给词卡加字段就得发新版本。
 *
 * 现在的取数顺序（见 services/dict.ts）：
 *   词库命中 → 有道 jsonapi 拉取并写库 → 正文词表兜底（`articleId` 可选）。
 *
 * ⚠️ **公开**：没加入的人也能查词（和看句子一样，是只读内容）。
 *    所以这里不挂 `authMiddleware`，也不该在响应里出现任何用户数据。
 * ⚠️ `entry: null` 是正常结果（词典里没这个词），不是 404 ——
 *    端上据此说「词典里没有这个词」，而不是弹一个错误。
 */
export const dictRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const lookupRoute = createRoute({
  method: 'get',
  path: '/:word',
  tags: ['词典'],
  summary: '查一个词的词典信息',
  description:
    '先查我们的词库；未命中从有道 jsonapi 拉取并写库；拉取失败且带了 articleId 时，' +
    '用这句正文的词表兜底（只含音标与句中释义）。',
  request: {
    params: z.object({ word: z.string() }),
    query: z.object({
      /** 词卡所在的句子 —— 只在有道失败时用于兜底 */
      articleId: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: DictLookupResponseSchema } },
      description: '成功（entry: null = 词典里没有这个词）',
    },
    400: errorResponse('词形不合法'),
  },
})

dictRoutes.openapi(lookupRoute, async (c) => {
  const raw = c.req.param('word')
  const articleId = c.req.query('articleId') ?? ''
  /**
   * ⚠️ 查词**不抛**（第三方失败已经在 service 里降级）——
   *    这里唯一可能"失败"的是词形为空（`/api/dict/%20`），回 400 让端上知道。
   */
  if (!String(raw ?? '').replace(/[^A-Za-z]/g, '')) {
    return c.json({ ok: false as const, error: '词形不合法', code: 'INVALID_REQUEST' }, 400)
  }
  const entry = await lookupDictEntry(raw, articleId ? { articleId } : {})
  return c.json({ ok: true as const, data: { entry } }, 200)
})
