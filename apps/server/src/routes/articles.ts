import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { eq } from 'drizzle-orm'
import { normalizeLevel, normalizeTags, plainWordsOf, today, todayReasonOf } from '@jushuo/shared'
import type { ArticleCard, ArticleDetail, StandardAudio } from '@jushuo/shared'
import { db } from '../db'
import { articles } from '../db/schema'
import { loadArticleContent } from '../services/content'
import {
  clampLimit,
  clampOffset,
  MAX_ARTICLE_LIMIT,
  parseLevels,
  parseList,
  queryArticleCards,
} from '../services/article-list'
import { fileIdOf } from '../services/standard-audio'
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  ArticleDetailSchema,
  errorResponse,
  ArticleListResponseSchema,
  LatestCardsResponseSchema,
  TodayArticleResponseSchema,
} from '../openapi/schemas'

export const articlesRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/** 通用句库查询的默认条数（用户 2026-09 定） */
const DEFAULT_ARTICLE_LIMIT = 50
/** 首页「最新上线」默认给几句、最多给几句 */
const DEFAULT_LATEST = 6
const MAX_LATEST = 50


/**
 * ⭐⭐ **句库查询**（通用）—— 按标签 / 难度筛选，按日期 / 参与人数排序。
 *
 * ⚠️ 公开接口，对所有人一样；「今天读哪一句」是**另一条**（`/api/articles/today`）。
 *
 * 参数口径（写进 OpenAPI，端侧照它拼）：
 *   · `tags`       逗号分隔，**任一命中**（OR）；空 = 不筛。例：`?tags=励志,旅行`
 *   · `difficulty` 逗号分隔的档位（0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2），**任一命中**；空 = 不筛
 *   · `q`          搜索关键词：原文或译文包含每个词（空白分词后 AND），大小写不敏感；空 = 不筛
 *   · `sort`       `date`（默认，上线时间倒序）| `participants`（参与人数倒序）
 *   · `limit`      1..100，默认 **50**
 *
 * ⚠️ 与 `GET /api/articles/latest` 的关系：这条是**通用查询**，
 *    那条是首页那一段的**固定口径**（默认 6、只按上线时间）——
 *    两者共用 services/article-list.ts 的同一个实现，参数默认值不同而已。
 */
const listArticlesRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['句库'],
  summary: '句库查询（关键词搜索 / 标签 / 难度筛选，日期 / 参与人数排序）',
  description:
    '公开接口。筛选与排序口径：\n\n' +
    '· `tags`：逗号分隔，**任一命中**（OR）；不传 = 不筛。例 `?tags=励志,旅行`\n' +
    '· `difficulty`：逗号分隔的档位 0/1/2/3，**任一命中**；不传 = 不筛\n' +
    '· `q`：句子搜索关键词 —— **原文或译文**包含关键词（按空白分词后每个词都要命中，大小写不敏感）；不传 = 不筛\n' +
    '· `sort`：`date`（默认，按上线时间倒序）或 `participants`（按参与人数倒序）\n' +
    '· `limit`：1..100，默认 50\n\n' +
    '⚠️ 内容读不到的句子会被剔除（宁可少一张卡，也不给一张点进去空白的）。',
  request: {
    query: z.object({
      tags: z.string().optional(),
      difficulty: z.string().optional(),
      /** 搜索关键词：原文或译文包含它（空白分词后 AND，大小写不敏感） */
      q: z.string().optional(),
      sort: z.enum(['date', 'participants']).optional(),
      limit: z.string().optional(),
      /** 从第几条开始（翻页；默认 0）—— 无限滚动用 */
      offset: z.string().optional(),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ArticleListResponseSchema } },
      description: '成功',
    },
  },
})

articlesRoutes.openapi(listArticlesRoute, async (c) => {
  const q = c.req.valid('query')
  const res = await queryArticleCards({
    tags: parseList(q.tags),
    levels: parseLevels(q.difficulty),
    q: q.q,
    sort: q.sort ?? 'date',
    limit: clampLimit(q.limit, DEFAULT_ARTICLE_LIMIT, MAX_ARTICLE_LIMIT),
    offset: clampOffset(q.offset),
  })
  // ⚠️ 不带 date（2026-09 统一「句子类响应不带日期」）—— 句库列表与"今天"无关
  // ⚠️ total 是**这一页之前的总命中数**（分页判据），不是"这一页几条"
  return c.json({ ok: true, data: { items: res.items, total: res.total } }, 200)
})

/**
 * ⭐ **最新上线** —— 句库里按上线时间倒序的最新 N 句（首页下半段那一段）。
 *
 * ⚠️⚠️ 它和「今天挑战」（`GET /api/articles/today?uid=<id>`）是**两个接口**：
 *    · 这条：**公开**、对所有人一样，答「最近上线了哪几句」，按 `articles.published_at` 排；
 *    · today：**按 uid**（或不带 uid = 匿名随机），答「今天适合读哪一句」，
 *      带 uid 时按 24 小时窗口 + 那个人的难度档。
 *    两者原来是同一个 `/api/schedules` 返回的两段 —— 那条接口已整体删除
 *    （schedules 表/接口都不再有，别让那个名字回来）。
 *
 * ⚠️ 2026-09 从 `GET /api/articles?latest=N` **独立出来**：通用查询占用了
 *    `/api/articles` 这个地址，首页那一段有自己的语义（默认 6 条、只按上线时间），
 *    所以给它一个**自己的地址**，别再用查询参数在通用接口上开一扇后门。
 *    ⚠️ 注册顺序：它必须排在下面 `/{id}` **之前**（Hono 同前缀按注册顺序匹配）。
 *
 * ⚠️ 与 `GET /api/articles/:id` 的分工：这条**瘦**，只够画一张卡片；
 *    词级数据（音标 / 释义 / 逐词音频）只在详情里给。
 *
 * ⚠️ **带 `date`**（与通用 `/api/articles` 的唯一区别）：它是"今天的列表"，
 *    端侧拿这个日期判"首屏缓存是不是今天的"（跨天不能再画）。
 */
const latestCardsRoute = createRoute({
  method: 'get',
  path: '/latest',
  tags: ['句库'],
  summary: '最新上线（句库按上线时间倒序的最新 N 句；带 date 供端侧按天缓存）',
  request: { query: z.object({ limit: z.string().optional() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: LatestCardsResponseSchema } },
      description: '成功（含服务端的今天，供端侧按天缓存）',
    },
  },
})

articlesRoutes.openapi(latestCardsRoute, async (c) => {
  const limit = clampLimit(c.req.valid('query').limit, DEFAULT_LATEST, MAX_LATEST)
  const { items } = await queryArticleCards({ sort: 'date', limit })
  return c.json({ ok: true, data: { date: today(), items } }, 200)
})

/**
 * ⭐⭐ **今日推荐已删除**（用户 2026-12-05 定）。
 *
 * 原来这里是 `GET /api/articles/today?uid=`：一天一句、按人群难度档推荐。
 * 它和"个性化播放列表"是**两套推荐并存** —— 而现在只有一条管线：
 * `GET /api/playlist`（三路召回 + 六项打分 + 配额重排，见 services/playlist.ts）。
 *
 * ⇒ 这条路由、`TodayArticleResponse` schema、`users.today_article_id` /
 *   `today_assigned_at` 两列、以及端侧的 `fetchToday()` 一并删掉。
 * ⚠️ 别再把它加回来：需要"今天读哪句"的地方，应该表达成
 *   "按某个 seed 取播放列表的第一条"，而不是第二套推荐。
 */

/**
 * ⚠️⚠️ 句子**详情**（`GET /api/articles/{id}`）2026-09 **搬走了**：
 *    现在在 `GET /api/article/{id}`（单数根 = 一条句子及其子资源，见 routes/article.ts）。
 *    这个文件只留**复数根** `/api/articles`：查询 / 最新上线 / 今日推荐 —— 都是"集合"。
 */
