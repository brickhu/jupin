import { createRoute, OpenAPIHono } from '@hono/zod-openapi'

import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import { TAG_VOCABULARY } from '@jushuo/shared'
import { TagsResponseSchema } from '../openapi/schemas'
import { listTagCounts } from '../services/article-list'

/**
 * ⭐⭐ **全部标签**（`GET /api/tags`，公开）—— tags 页要的那一份。
 *
 * ⚠️ **公开**：它只是句库的目录信息（有哪些标签、各有几篇），
 *    与句库查询（`GET /api/articles`）同一类，本来就不需要身份。
 *
 * ⚠️ **固定返回 12 个共鸣标签**（词表顺序，不按 count 排序）—— 分类是产品定的闭集，
 *    不是"句库里出现过的标签"。每个标签带固定 `emoji`，前端直接用，不再维护一份映射。
 * ⚠️ 计数：只算**已上线且正文读得到**的文章 —— 与列表接口逐条对齐；
 *    `count = 0` 的标签也返回。
 *
 * ⚠️ **搜索不在这里做**：标签总量是几十个，端侧本地过滤更快，
 *    也不用为每个输入字符发一次请求（tags 页就是这么实现的）。
 */
export const tagsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const listTagsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['句库'],
  summary: '全部标签 + 各自的文章数（公开）',
  description:
    '⚠️ 固定返回 12 个共鸣标签（词表顺序），每个带固定 emoji；`count = 0` 也返回。\n' +
    '⚠️ `count` 只算**已上线且正文读得到**的文章 —— 与 `GET /api/articles` 同一口径，\n' +
    '点一个标签进去看到的就是 `count` 篇。',
  responses: {
    200: {
      content: { 'application/json': { schema: TagsResponseSchema } },
      description: '成功（空句库时 items 为空数组）',
    },
  },
})

tagsRoutes.openapi(listTagsRoute, async (c) => {
  const counts = new Map((await listTagCounts()).map((t) => [t.tag, t.count]))
  const items = TAG_VOCABULARY.map((t) => ({
    tag: t.name,
    emoji: t.emoji,
    count: counts.get(t.name) ?? 0,
  }))
  return c.json({ ok: true as const, data: { items } }, 200)
})
