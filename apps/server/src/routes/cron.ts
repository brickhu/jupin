import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { timingSafeEqual } from 'node:crypto'

import { env } from '../env'
import { defaultHook } from '../openapi'
import { errorResponse } from '../openapi/schemas'
import { inspectOrders, probeWxOrders, sweepStaleOrders } from '../services/order'
import { errText } from '../services/wx-access-token'
import { sweepStaleSubmissions } from '../services/sweep'
import { sendCheckinReminders } from '../services/checkin-reminder'
import { processPendingAdRewards } from '../services/ad-energy'

/**
 * ⭐⭐ **定时触发器打进来的运维接口**（微信云托管的「定时触发器」）。
 *
 * ## 它解决的是「兜底清扫兜不住」这件事
 *
 * `services/sweep.ts` 要修的两个洞，它自己的注释里写得很清楚 ——
 * **都不在"某次请求出错"，而在"没人来问"**：
 *
 *   ① 悬空的 `scoring` 行：心跳判死与接管只在**有入站轮询**时发生。
 *      用户提交完就退出小程序、容器又被缩容回收 ⇒ 这条行永远停在 scoring，
 *      那 2 点能量从此**既不全扣也不退回**。
 *   ② 已出分但没结算：`settle` 只跑一次（守卫是 `cookies_earned IS NULL`），
 *      进程死在写分数与 settle 之间 ⇒ 分数看得见、能量扣了，
 *      但连战与饼干**全漏发，且永不补**。
 *
 * ⚠️⚠️ 而它原来的触发方式是**惰性**的（进程启动一次 + 用户读数据时按节流跑一次）——
 *    **恰恰在"没人来问"的时候不跑**，也就是它要修的那两个场景 ✗
 *    ⇒ 定时触发器不是"加一个提醒功能"，是**让这个兜底真的兜住**。
 *
 * ## 为什么平台触发器不算"常驻定时器"
 *
 * `sweep.ts` 里写着「不引入定时器 —— 云托管上进程随时会被回收，**常驻定时器**
 * 本来就不可靠」。⚠️ 那句反对的是 `setInterval` 那种**进程内的**定时器；
 * 而云托管定时触发器是**平台级**的：到点起一个新实例、打一次这个接口 ✓
 * ⇒ 那条理由**不适用于它**。
 *
 * ## 安全
 *
 * ⚠️ 与 ADMIN_TOKEN 同一条规矩：**没配 = 503、配错 = 401**，绝不"没配就放行"。
 * ⚠️ 用**专用**的 `CRON_SECRET` 而不是复用 ADMIN_TOKEN —— 见 env.ts 里的说明
 *    （控制台里的口令更容易被看到，而两件事的爆炸半径差很远）。
 *
 * ⭐ `/api/cron/reminders` 是连战打卡提醒（prd §7.8.1 线 A）：窗口窄、按用户分时，
 *    由容器内 crond 每分钟调一次；同样只认 CRON_SECRET。
 */
export const cronRoutes = new OpenAPIHono({ defaultHook })

/**
 * ⭐ `/health` 的「容器内 cron 到底跑没跑」自述。
 *
 * ⚠️ cron 是容器内 **localhost** 调用的 —— 微信云托管的 accesslog 只记网关进来的请求，
 *    看不到它。所以没有这个的话，"cron 起没起来"只能靠猜。
 *   lastSweepAt：最近一次 /api/cron/sweep 开始处理的时间（ms）；null = 从没跑过
 *   lastSweepOk：最近一次有没有走到返回（false = 中途抛了）
 *   lastRemindAt：最近一次 /api/cron/reminders 开始处理的时间（ms）；null = 从没跑过
 *   lastRemindOk：最近一次有没有走到返回（false = 中途抛了）
 *   lastRemindSent / lastRemindFailed：最近一轮提醒的发送结果计数
 */
export const cronRuntime: {
  lastSweepAt: number | null
  lastSweepOk: boolean
  lastRemindAt: number | null
  lastRemindOk: boolean
  lastRemindSent: number
  lastRemindFailed: number
} = {
  lastSweepAt: null,
  lastSweepOk: false,
  lastRemindAt: null,
  lastRemindOk: false,
  lastRemindSent: 0,
  lastRemindFailed: 0,
}

/** 定长比较，避免用时间侧信道猜口令（与 routes/admin.ts 同一实现） */
function sameSecret(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}

cronRoutes.use('*', async (c, next) => {
  const configured = env.CRON_SECRET
  if (!configured) {
    return c.json({ ok: false, error: '服务端没有配置 CRON_SECRET（定时接口未启用）' }, 503)
  }
  const header = c.req.header('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token || !sameSecret(token, configured)) {
    return c.json({ ok: false, error: 'CRON_SECRET 不正确' }, 401)
  }
  await next()
})

const sweepRoute = createRoute({
  method: 'post',
  path: '/sweep',
  tags: ['运维'],
  summary: '兜底清扫（定时触发器用）—— 判失败退能量 + 补结算与补领饼干 + 清过期的无效提交',
  /**
   * ⚠️ 这一条**不进 OpenAPI 文档的公开面**也可以接受，但留着更好：
   *    ops 要能查"这个接口到底干什么"。
   * ⚠️ 用 POST 而不是 GET：它会改数据，不该被浏览器预取或者被当成幂等的读。
   */
  security: [{ cronToken: [] }],
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              /** 判失败并退回能量的条数 */
              failed: z.number().int(),
              /** 补跑结算的条数 */
              resettled: z.number().int(),
              /** 补领成功饼干的提交条数（不是饼干数） */
              claimed: z.number().int(),
              /** 清掉的过期「无效提交」行数（不计参与/榜单，见 services/sweep.ts 的 FAILED_TTL_MS） */
              purged: z.number().int(),
              /** 看广告补能量的待补发（新增 / 本轮扫描 / 真发 / 发了通知） */
              adRewards: z.object({
                scanned: z.number().int(),
                granted: z.number().int(),
                notified: z.number().int(),
              }),
            }),
          }),
        },
      },
      description: '成功（failed / resettled / claimed / purged 都是这次真的处理了几条）',
    },
    401: errorResponse('CRON_SECRET 不正确'),
    503: errorResponse('服务端没有配置 CRON_SECRET'),
  },
})

cronRoutes.openapi(sweepRoute, async (c) => {
  cronRuntime.lastSweepAt = Date.now()
  cronRuntime.lastSweepOk = false
  /**
   * ⚠️⚠️ 传 `force = true`：默认那次 60 秒节流是给"每个请求都可能来一下"设计的，
   *    现在由容器内 crond **每分钟**调一次（见 Dockerfile + tools/cron-sweep.sh）；
   *    force 让每次 cron 都真扫，不赌上一分钟有没有人来过。
   */
  const r = await sweepStaleSubmissions(true)
  /**
   * ⭐⭐ **支付订单也顺手扫一遍**（⭐ 用户 2026-10-09 报的"支付成功但半天不到账"✓）
   *
   * ⚠️ 为什么必须在这一轮里做：⭐ 支付发货**原本一条服务端兜底都没有** ✗ ——
   *    只靠「微信推送」和「端侧 3.6 秒的查单」✓
   *    ⇒ ⚠️ 推送丢了 + 端侧那 3.6 秒没等到 ⇒ ⭐ **那一单永远停在 pending** ✗✗
   *    ⇒ ⭐ 而这一轮**跟用户在不在页面上无关** ✓✓
   *
   * ⚠️ 它只扫"**pending 且创建超过 3 分钟**"的 ✓（⭐ 太新的交给端侧自己查 ✓）
   * ⚠️ 失败的**不影响**这一轮的返回 ✗ —— ⭐ 单笔查不动下一轮还会再扫 ✓
   */
  let orders: unknown = null
  try {
    orders = await sweepStaleOrders()
  } catch (err) {
    console.error('[cron] 兜底查单失败（不影响清扫）：' + errText(err))
  }
  /**
   * ⭐ 看广告补能量的待补发（prd §7.7）：受理时因间隔暂缓的那几笔，
   *    过了最小间隔就自动补发 + 发站内通知 —— 不依赖用户回到能量页。
   */
  let adRewards = { scanned: 0, granted: 0, notified: 0 }
  try {
    adRewards = await processPendingAdRewards()
  } catch (err) {
    console.error('[cron] 广告能量补发失败（不影响清扫）：' + errText(err))
  }
  /**
   * ⭐ **可选的按单号精确查询**（⭐ 只读 ✓）
   * ⚠️ 用法：⭐ body `{"outTradeNos": ["JPMV0…"]}` ✓
   * ⚠️ 它跟清扫无关 ✗ —— ⭐ 纯粹是为了"这几笔到底在不在我们库里" ✓
   */
  let inspect: unknown = null
  let probe: unknown = null
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      outTradeNos?: unknown
      wxOrderIds?: unknown
      openid?: unknown
      payEnv?: unknown
    }
    const nos = Array.isArray(body.outTradeNos)
      ? body.outTradeNos.filter((x): x is string => typeof x === 'string')
      : []
    if (nos.length) inspect = await inspectOrders(nos.slice(0, 50))
    /**
     * ⭐ **可选：拿微信侧单号直接问微信**（⭐ 只读 ✓）
     * ⚠️ body：⭐ `{"wxOrderIds": ["180003780220371"], "openid": "oXXX", "payEnv": 0}` ✓
     */
    const wxIds = Array.isArray(body.wxOrderIds)
      ? body.wxOrderIds.filter((x): x is string => typeof x === 'string')
      : []
    const oid = typeof body.openid === 'string' ? body.openid : ''
    const pe = typeof body.payEnv === 'number' ? body.payEnv : 0
    if (wxIds.length && oid) probe = await probeWxOrders(wxIds.slice(0, 20), oid, pe)
  } catch {
    /* ⚠️ 没有 body / 不是 json ⇒ 就是普通的定时清扫 ✓ */
  }
  cronRuntime.lastSweepOk = true
  return c.json({ ok: true as const, data: { ...r, orders, inspect, probe, adRewards } }, 200)
})

const remindersRoute = createRoute({
  method: 'post',
  path: '/reminders',
  tags: ['运维'],
  summary: '打卡提醒（订阅消息）—— 北京时间 18:00–18:59 按用户分时下发，一人一天一条',
  /**
   * ⚠️ 与 sweep 同理用 POST：它会写发送记录、调微信接口，不是只读。
   * ⚠️ 不在窗口内 / 总开关关闭时返回 {sent:0, failed:0}（不是错误）。
   */
  security: [{ cronToken: [] }],
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            ok: z.literal(true),
            data: z.object({
              sent: z.number().int().openapi({ description: '本轮发送成功条数' }),
              failed: z.number().int().openapi({ description: '本轮发送失败条数（已记失败，当天不重试）' }),
            }),
          }),
        },
      },
      description: '成功（窗口外 / 开关关闭时两个计数都是 0）',
    },
    401: errorResponse('CRON_SECRET 不正确'),
    503: errorResponse('服务端没有配置 CRON_SECRET'),
  },
})

cronRoutes.openapi(remindersRoute, async (c) => {
  cronRuntime.lastRemindAt = Date.now()
  cronRuntime.lastRemindOk = false
  const r = await sendCheckinReminders()
  cronRuntime.lastRemindSent = r.sent
  cronRuntime.lastRemindFailed = r.failed
  cronRuntime.lastRemindOk = true
  return c.json({ ok: true as const, data: r }, 200)
})
