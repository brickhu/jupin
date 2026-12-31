import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  errorResponse,
  ParticipationRecordResponseSchema,
  SubmissionAudioResponseSchema,
  WxacodeResponseSchema,
} from '../openapi/schemas'
import { participationRecordById } from '../services/participations'
import { wxacodeBase64 } from '../services/wxacode'

/**
 * ⭐⭐ **参与详情（公开）** —— `GET /api/participation/{id}`
 *
 * ⚠️ `{id}` 就是 **`participations.id`** —— 一个**派生**的对外地址：
 *    `sha256(userId + ':' + articleId)` 的前 24 位十六进制（见 db/schema.ts 与迁移 0057）。
 *
 * ⚠️⚠️ 为什么不是自增 id：这张表是**重算式**派生索引（rebuildParticipations 会整表重建）——
 *    自增 id 一重建就换号，已经发出去的链接会指到别人身上。
 *    哈希出来的值**重建前后逐行相等**，这正是"重建前后必须一模一样"那条验收判据要的。
 *
 * ⚠️ **公开**，理由与榜单一致：分数 / 次数 / 名次本来就公开（见 routes/leaderboards.ts）；
 *    这里多给的 `words` / `links` 是**句子本身的快照**，不是这个人的隐私。
 *
 * ⚠️ 取数只走 `participationRecordById`（与 `/api/user/participation/{articleId}` 共用
 *    `toParticipationRecord` + `getRank`）—— 保证"从榜单点进来"看到的数就是榜上那一行的数。
 */
export const participationRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

const detailRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['参与'],
  summary: '某位用户在某一句上的参与详情（公开）',
  description:
    '⭐ **分享回流的取数口**：小程序码里带的是 `participation=<id>`，打开后由它取这一行，\n' +
    '再回查资料（`userId` → `/api/profile/{id}`）与句子内容（`articleId`）。\n' +
    '这条是**稳定、公开**的地址（不含"我"的视角），id 正是派生值（重建不变）。\n\n' +
    '⚠️ `{id}` = **`participations.id`**（派生地址：`sha256(userId + \':\' + articleId)` 前 24 位）。\n' +
    '它是**稳定的** —— 整表重建后不变，所以链接可以放心发出去。\n\n' +
    '⚠️ 没参与过 ⇒ `data` 为 **null**（不是 404、也不是一条全 0 的假记录）——\n' +
    '与 `GET /api/user/participation/{articleId}` 同一套语义：0 分是合法成绩，\n' +
    '把「没挑战过」显示成「最高 0 分」是错的。\n' +
    '⚠️ 地址不是 24 位十六进制 ⇒ 404。\n\n' +
    '⚠️ **录音默认不公开**：只有分享链接带 `audio=true`（用户主动选「带语音分享」）时才下发 `audio`；\n' +
    '不带 / 值不对 ⇒ `audio` 为 null。本人看自己的走 `/api/user/*`。',
  request: {
    params: z.object({
      id: z.string().openapi({ description: '参与记录的地址 = participations.id（24 位十六进制）' }),
    }),
    query: z.object({
      audio: z.string().optional().openapi({ description: 'true = 这次分享带语音' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: ParticipationRecordResponseSchema } },
      description: '成功（这一句没参与过时 `data` 为 null）',
    },
    404: errorResponse('地址形状不对（不是 24 位十六进制）'),
  },
})

participationRoutes.openapi(detailRoute, async (c) => {
  const id = c.req.param('id')

  // ⚠️ 先按形状挡一道（24 位十六进制）就别去查库 —— 顺手也挡住"拿别人的东西当 id 试"的杂音
  if (!/^[0-9a-f]{24}$/.test(id)) {
    return c.json({ ok: false as const, error: '这个参与记录不存在' }, 404)
  }

  /** ⚠️ 只有分享链接显式带 audio=true 才解析并下发 audio；默认连解析都不做 */
  const withAudio = c.req.query('audio') === 'true'
  const record = await participationRecordById(id, { withAudio })
  return c.json({ ok: true as const, data: record }, 200)
})

/**
 * ⭐ **排行榜卡片的点听**（`GET /api/participation/{id}/audio`，公开）—— 2026-12-18 用户定
 * 「参与者可以点击收听」。
 *
 * ⚠️ 这是「录音默认不公开」（prd §7.11）的**明确例外**：排行榜上**被采纳的那一份**录音
 *    可以公开收听；别用它把「每次提交的临时成绩单录音」也放出来 —— 那条路仍然只有本人能取
 *    （`/api/challenge/{sid}/audio` 的 owner 判据不动）。
 * ⚠️ 地址要**现场解析**（`participationRecordById(..., {withAudio:true})`）：
 *    落库的 audio_url 可能是过期临时地址；解析不出来 ⇒ audio 为 null（不报错）。
 * ⚠️ 这条参与的主人关闭榜单收听（`participations.show_recording=false`）时也回 null；
 *    带语音分享回流不走这个接口（分享详情已直接下发 audio），所以不受影响。
 * ⚠️ 不返回整个参与记录（那还带 words / wordScores 等大字段）—— 这里只给播放要的地址。
 */
const audioRoute = createRoute({
  method: 'get',
  path: '/{id}/audio',
  tags: ['参与'],
  summary: '排行榜上这条参与记录的被采纳录音（公开，可点听）',
  request: {
    params: z.object({
      id: z.string().openapi({ description: '参与记录 id = participations.id（24 位十六进制）' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SubmissionAudioResponseSchema } },
      description: '成功（audio 为 null = 没有可播的录音，或录音主人关闭了榜单收听）',
    },
    404: errorResponse('地址形状不对（不是 24 位十六进制）'),
  },
})

participationRoutes.openapi(audioRoute, async (c) => {
  const id = c.req.param('id')
  if (!/^[0-9a-f]{24}$/.test(id)) {
    return c.json({ ok: false as const, error: '这个参与记录不存在' }, 404)
  }
  const record = await participationRecordById(id, { withAudio: true })
  /** ⭐ 只拦榜单点听：关闭后返回空音频；带语音分享回流仍走 detail 的 audio=true */
  if (!record?.audio || record.showRecording === false) {
    return c.json({ ok: true as const, data: { audio: null } }, 200)
  }
  const src = record.audio.url
  return c.json(
    {
      ok: true as const,
      data: { audio: { kind: /^cloud:\/\//.test(src) ? ('cloud' as const) : ('http' as const), src } },
    },
    200,
  )
})

/**
 * ⭐⭐ **战绩卡上的小程序码**（`GET /api/participation/{id}/wxacode`，公开）。
 *
 * 二维码内容 = `pages/index/index?participation=<id>`（带语音时 `&audio=true`，见 `wxacodePathOf`）：
 * 扫码打开首页→ 照常加载推荐播放列表 → 弹这一条战绩的浮层。
 *
 * ⚠️ 公开：任何人拿到分享图都能取这张码（码本身就是给所有人扫的）。
 * ⚠️ 生成前先确认这一行存在 —— 别为不存在的战绩白烧一张（微信这个接口有总量上限）。
 */
const wxacodeRoute = createRoute({
  method: 'get',
  path: '/{id}/wxacode',
  tags: ['参与'],
  summary: '参与战绩卡的小程序码（公开）',
  description:
    '返回图片的 base64（`is_hyaline:true`，透明底 PNG）。小程序码 path 固定为\n' +
    '`pages/index/index?participation=<id>`（带语音时 `&audio=true`）。\n\n' +
    '⚠️ 按参与 id 缓存一天：同一条战绩反复分享不重复生成（微信接口有总量上限）。\n' +
    '⚠️ `audio=true` ⇒ 码的 path 带 `&audio=true`，扫码回流时公开详情会下发语音；\n' +
    '    不带 ⇒ 默认不公开语音。\n' +
    '⚠️ 缺少 WX_APPID / WX_SECRET 或微信侧报错 ⇒ 502，客户端显示「小程序码没生成，点重试」。',
  request: {
    params: z.object({
      id: z.string().openapi({ description: '参与记录的地址 = participations.id（24 位十六进制）' }),
    }),
    query: z.object({
      audio: z.string().optional().openapi({ description: 'true = 生成带语音的分享码' }),
    }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: WxacodeResponseSchema } },
      description: '成功（base64 图片）',
    },
    404: errorResponse('地址形状不对 / 这一行不存在'),
    502: errorResponse('微信接口调用失败（凭证 / 网络 / 页面未发布）'),
  },
})

participationRoutes.openapi(wxacodeRoute, async (c) => {
  const id = c.req.param('id')
  if (!/^[0-9a-f]{24}$/.test(id)) {
    return c.json({ ok: false as const, error: '这个参与记录不存在' }, 404)
  }
  const record = await participationRecordById(id, { withAudio: false })
  if (!record) return c.json({ ok: false as const, error: '这个参与记录不存在' }, 404)

  const withAudio = c.req.query('audio') === 'true'
  try {
    const base64 = await wxacodeBase64(id, withAudio)
    return c.json({ ok: true as const, data: { base64 } }, 200)
  } catch (err) {
    console.warn('[wxacode] ' + (err as Error).message)
    return c.json({ ok: false as const, error: (err as Error).message }, 502)
  }
})
