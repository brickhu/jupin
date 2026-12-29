import { createHash, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { getConnInfo } from '@hono/node-server/conninfo'

import { db } from '../db'
import { users } from '../db/schema'
import { env } from '../env'
import { FixedWindowRateLimiter, resolveClientAddress } from '../lib/rate-limit'
import { signToken } from '../lib/token'
import { createUserByOpenid, findUserByOpenid } from '../services/user'
import { buildMeView } from '../services/me-view'
import { WxLoginError, code2session, hasAppSecret, syntheticIdentity } from '../services/wx-login'
import {
  normalizeAge,
  normalizeAvatarUrl,
  normalizeBio,
  normalizeGender,
  normalizeNickname,
  setReviewNickname,
} from './user'

export const authRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })
import type { Variables } from '../middleware/auth'
import { resolveOpenid } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  MeResponseSchema,
  TokenResponseSchema,
  errorResponse,
  okEnvelope,
} from '../openapi/schemas'

/** 审核账号密码登录的限流：同一来源 5 分钟内最多 10 次 */
const reviewLoginLimiter = new FixedWindowRateLimiter(10, 5 * 60_000)

function safeSecretEquals(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

/** 审核账号的稳定合成凭据（不是微信号；长度固定、不含用户输入） */
function reviewOpenidOf(username: string): string {
  return 'review:' + createHash('sha256').update(username).digest('hex').slice(0, 32)
}


/**
 * 微信登录：wx.login 拿到的 code → openid → 签发 token。
 *
 * ⚠️⚠️ **这里不注册**（2026-09 用户定：注册不能做成自动的）。
 *    它只把凭据换成一张 token，**不碰 `users` 表**：
 *      · 已经加入过 → 顺带回 id / 昵称；
 *      · 还没加入   → `user: null`，token 里照样带凭据（userId=0 仅用于日志）。
 *    之后任何一个 `/api/user/*` 请求都会回 403 `NOT_REGISTERED`，端侧据此走加入页。
 *    建行的唯一入口是下面的 `POST /api/auth/register`。
 *
 * ⚠️ 部署到微信云托管后，走 callContainer 的请求**根本不需要走这个接口**：
 *    微信网关直接注入 x-wx-openid，见 middleware/auth.ts 路径①。
 *    本接口保留给「本地联调 / 公网访问」这条降级路径。
 */

/**
 * ⭐ 顺带把 **session_key** 落库。
 *
 * ⚠️ 为什么登录接口要管这件事：虚拟支付的**用户态签名**要 session_key，
 *    而它只能从 code2Session 拿。线上主通道是 callContainer（openid 由网关注入），
 *    那条路上**永远拿不到它** —— 所以两条路各自把能拿到的顺手存下来：
 *      · 这条（login）：本来就在换，顺带存
 *      · 商店下单（`POST /api/user/shop/order`）：请求体带 `code` 时换一次并落库
 * ⚠️ 它是敏感凭证：只写库、绝不下发、也不要打进日志。
 */
async function saveSessionKey(userId: number, sessionKey: string): Promise<void> {
  if (!sessionKey) return
  await db
    .update(users)
    .set({ sessionKey, sessionKeyAt: new Date() })
    .where(eq(users.id, userId))
}

/**
 * ⭐ 解析身份 —— 两条路：真实 code2Session，或（仅本地）合成一个稳定身份。
 *
 * ⚠️⚠️ 「本地换不到真 openid，只能用假的」是个**误解**：
 *    开发者工具里的 wx.login 拿到的 code 是**真的**，
 *    换回来的就是**开发者本人微信账号的 openid**（跟真机上是同一个）。
 *    所以判据是「配没配 appid/secret」，**不是** NODE_ENV。
 *
 *    之前按 NODE_ENV 分流、本地用合成 openid，代价很大：
 *    code 每次 wx.login 都变，而小程序每次启动都登录一次（app.ts 的 onLaunch）
 *    ⇒ 每次重新加载都换一个 openid = 每次都变成「刚注册、还没起过名字的新用户」。
 *    症状就是那句让人抓狂的话：「我明明加入过了，怎么又让我加入」。
 *    ——身份本来就在，是我们自己把它丢了，不是本地拿不到。
 */
async function resolveIdentity(
  code: string,
  as?: string,
): Promise<{ openid: string; sessionKey: string }> {
  if (hasAppSecret()) {
    const s = await code2session(code)
    return { openid: s.openid, sessionKey: s.sessionKey }
  }

  /**
   * 兜底：连 appid/secret 都没配（只想跑个离线 mock）→ 合成一个**稳定**的假身份。
   * ⚠️ 绝不能是生产环境：线上没配密钥应该直接失败，而不是给每个人发一个共享账号
   *    —— 那等于把所有人的成绩混在一条记录里。
   */
  if (process.env.NODE_ENV === 'production') {
    throw new WxLoginError('服务端未配置 WX_APPID / WX_SECRET，无法登录')
  }
  const s = syntheticIdentity(as)
  console.warn('[auth] 未配置 WX_APPID/WX_SECRET，使用合成的本地身份 ' + s.openid)
  return s
}

const authLoginRoute = createRoute({
  method: 'post',
  path: '/login',
  tags: ['身份'],
  summary: '登录：用 wx.login 的 code 换 token（本地/公网通道用）',
  request: { body: { content: { 'application/json': { schema: z.object({ code: z.string().optional(), as: z.string().optional() }) } } } },
  responses: {
    200: {
      content: { 'application/json': { schema: TokenResponseSchema } },
      description: '成功',
    },
    400: errorResponse('缺少 code / code 无效'),
    401: errorResponse('code 换不到身份（登录失败）'),
    500: errorResponse('微信接口异常'),
  },
})

authRoutes.openapi(authLoginRoute, async (c) => {
  const { code, as } = await c.req.json<{ code?: string; as?: string }>().catch(() => ({}) as {
    code?: string
    as?: string
  })
  if (!code) return c.json({ ok: false, error: '缺少 code' }, 400)

  let identity: { openid: string; sessionKey: string }
  try {
    identity = await resolveIdentity(code, as)
  } catch (err) {
    const status = err instanceof WxLoginError ? 401 : 500
    return c.json({ ok: false, error: (err as Error).message }, status)
  }

  /**
   * ⚠️⚠️ **只查，不建**（见文件头）。未加入也照常发 token ——
   *    token 里带的是**凭据**（openid），userId 只是签发那一刻的行号（未加入时 0），
   *    鉴权只认凭据（见 lib/token.ts），所以这张 token 对后续请求是有效的，
   *    只是 `/api/user/*` 会回 403 NOT_REGISTERED，直到用户真的加入。
   */
  const user = await findUserByOpenid(identity.openid)
  // ⚠️ session_key 只能挂在一行上 —— 没注册就没有行可挂（下单本来也要求已加入）
  if (user) await saveSessionKey(user.id, identity.sessionKey)

  return c.json({
    ok: true,
    data: {
      token: signToken(user?.id ?? 0, identity.openid),
      user: user ? { id: user.id, nickname: user.nickname } : null,
    },
  }, 200)
})

/**
 * ⭐ **审核账号密码登录**（`POST /api/auth/review-login`）。
 *
 * ⚠️ 只在服务端显式配置 `REVIEW_LOGIN_USER` / `REVIEW_LOGIN_PASSWORD` 时可用；
 *    账号映射到一个固定合成 openid 的普通用户行（昵称取 `REVIEW_LOGIN_NICKNAME`），
 *    复用正常 token / 鉴权链路，不引入第二套权限体系。
 * ⚠️ 凭据不写进仓库、不下发；比较用 SHA-256 + timingSafeEqual。
 */
const reviewLoginRoute = createRoute({
  method: 'post',
  path: '/review-login',
  tags: ['身份'],
  summary: '审核账号密码登录（仅配置了 REVIEW_LOGIN_* 时可用）',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            username: z.string(),
            password: z.string(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: TokenResponseSchema } },
      description: '成功',
    },
    401: errorResponse('账号或密码错误'),
    404: errorResponse('未配置审核账号'),
    429: errorResponse('尝试过于频繁'),
  },
})

authRoutes.openapi(reviewLoginRoute, async (c) => {
  const expectedUser = String(env.REVIEW_LOGIN_USER ?? '').trim()
  const expectedPassword = String(env.REVIEW_LOGIN_PASSWORD ?? '')
  if (!expectedUser || !expectedPassword) {
    return c.json({ ok: false, error: '审核账号未配置' }, 404)
  }

  let remoteAddress = ''
  try {
    remoteAddress = getConnInfo(c).remote.address ?? ''
  } catch {
    /* 测试 / 非 Node 适配器 */
  }
  const gate = reviewLoginLimiter.consume(
    resolveClientAddress(remoteAddress, c.req.header('x-forwarded-for')),
  )
  if (!gate.allowed) {
    c.header('Retry-After', String(gate.retryAfterSec))
    return c.json({ ok: false, error: '尝试过于频繁，请稍后再试' }, 429)
  }

  const body = await c.req
    .json<{ username?: string; password?: string }>()
    .catch(() => ({}) as { username?: string; password?: string })
  const username = String(body.username ?? '').trim()
  const password = String(body.password ?? '')
  if (!safeSecretEquals(username, expectedUser) || !safeSecretEquals(password, expectedPassword)) {
    return c.json({ ok: false, error: '账号或密码错误' }, 401)
  }

  const openid = reviewOpenidOf(expectedUser)
  const nickname = (String(env.REVIEW_LOGIN_NICKNAME ?? '').trim() || expectedUser).slice(0, 64)
  let user = await findUserByOpenid(openid)
  if (!user) user = await createUserByOpenid(openid)
  if (user.nickname !== nickname) {
    await setReviewNickname(user.id, nickname)
    user = (await findUserByOpenid(openid)) ?? user
  }
  return c.json(
    {
      ok: true,
      data: {
        token: signToken(user.id, openid),
        user: { id: user.id, nickname: user.nickname },
      },
    },
    200,
  )
})

/**
 * ⭐⭐⭐ **注册**（`POST /api/auth/register`）—— **全站唯一的建行入口**。
 *
 * 口径（用户 2026-09 定）：注册必须是**用户自己的一个动作**，
 * 不能是"打开小程序顺手建一行"。所以：
 *   · 它只在「加入句拼」页按下「确认加入」时被调用（见端侧 profile-form）；
 *   · 建行与保存资料在**同一个请求**里完成 —— 用户点了加入，他就既有了账号
 *     也有了榜上显示的名字；
 *   · 幂等：已经注册过的人再调它，只是更新资料，不会建出第二行。
 *
 * ⚠️ 它挂在 `/api/auth/*` 下（**公开前缀**），所以端点自己要先解析凭据
 *    （`resolveOpenid`）：认不出人 → 401；认得出但库里没有 → 那正是本次要做的事。
 *    ⚠️ 不能挂在 `/api/user/*` 下：那条路径上的 authMiddleware 会因为
 *      "还没注册"直接 403，注册请求根本到不了这里。
 */
const registerRoute = createRoute({
  method: 'post',
  path: '/register',
  tags: ['身份'],
  summary: '注册（唯一建行点）：加入句拼时创建账号并保存资料',
  description:
    '⚠️ 这是**唯一**会创建 `users` 行的接口。' +
    '只有用户在「加入句拼」页主动提交时才应调用它；' +
    '其它任何"顺手取用户"的路径都不得建行（见 middleware/auth.ts）。\n\n' +
    '幂等：已注册的人再调只更新资料。返回完整的「我是谁」，端侧据此直接落 store。',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            nickname: z.string().nullish(),
            avatarUrl: z.string().nullish(),
            gender: z.enum(['male', 'female']).nullish(),
            age: z.number().nullish(),
            bio: z.string().nullish(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: MeResponseSchema } },
      description: '加入成功（已注册时是资料更新）',
    },
    400: errorResponse('昵称不能为空（1–32 个字符）'),
    401: errorResponse('没有可识别的身份（未登录）'),
    500: errorResponse('注册失败（建号/落库异常，请重试）'),
  },
})

authRoutes.openapi(registerRoute, async (c) => {
  const openid = await resolveOpenid(c)
  if (!openid) {
    return c.json({ ok: false, error: '未登录', code: 'AUTH_REQUIRED' }, 401)
  }

  const body = await c.req
    .json<{
      nickname?: string
      avatarUrl?: string
      gender?: string | null
      age?: number | string | null
      bio?: string | null
    }>()
    .catch(() => ({}) as Record<string, never>)

  const nickname = normalizeNickname(body.nickname)
  if (!nickname) return c.json({ ok: false, error: '昵称不能为空（1–32 个字符）' }, 400)

  /**
   * ⚠️ 三态语义与 `/api/user/profile` 一致：**键不存在 = 不改这一格**。
   *    加入页只发昵称（头像在注册之后单独传，因为上传路径要 uid）。
   */
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k)
  const patch: {
    nickname: string
    avatarUrl?: string
    gender?: 'male' | 'female' | null
    age?: number | null
    bio?: string | null
  } = { nickname }
  const avatarUrl = normalizeAvatarUrl(body.avatarUrl)
  if (avatarUrl) patch.avatarUrl = avatarUrl
  if (has('gender')) patch.gender = normalizeGender(body.gender)
  if (has('age')) patch.age = normalizeAge(body.age)
  if (has('bio')) patch.bio = normalizeBio(body.bio)

  // ⭐ 建行（幂等）→ 写资料 → 回查最新那一行
  const created = await createUserByOpenid(openid)
  await db.update(users).set(patch).where(eq(users.id, created.id))

  /**
   * ⚠️ 回查走 services 的 findUserByOpenid，**不在路由里整行取 users** ——
   *    那条写法被 identity-guard.test.ts 盯着（凭据不许进响应体，整行最容易被顺手发出去）。
   */
  const fresh = await findUserByOpenid(openid)
  if (!fresh) return c.json({ ok: false, error: '注册失败，请重试' }, 500)

  return c.json({ ok: true, data: await buildMeView(fresh) }, 200)
})
