import type {
  ApiResult,
  ArticleEventItem,
  PlaylistResponse,
  ViewReportResponse,
  ArticleParticipationsResponse,
  FolloweeReadersResponse,
  ParticipationLikeResponse,
  MyParticipationLikesResponse,
  ArticleStatsResponse,
  TagsResponse,
  EnergyResponse,
  MeResponse,
  ParticipationRecord,
  ParticipationsResponse,
  WxacodeResponse,
  ProfileUpdate,
  ProfileUpdateResponse,
  RecordingVisibilityResponse,
  UserProfileResponse,
  FollowStateResponse,
  NotificationListResponse,
  NotificationUnreadResponse,
  NotificationReadResponse,
  ArticleFavoriteCountsResponse,
  ArticlePlayStatsResponse,
  FavoritedResponse,
  ArticleListResponse,
  MakeupResponse,
  RepairResponse,
  CookiesResponse,
  PointsResponse,
  WordStatsResponse,
  ClaimCookiesResponse,
  ExchangeResponse,
  AdEnergyResponse,
  AdEventReportResponse,
  AdEventInput,
  FavoritesResponse,
  ParticipationSubmissionsResponse,
  ShopGoodsResponse,
  ShopOrderResponse,
  UserOrdersResponse,
  TokenResponse,
  StreakRecordResponse,
  StreakView,
  SubmissionAudioResponse,
  SubmissionStatusResponse,
  DictLookupResponse,
  VocabListResponse,
  VocabSummaryResponse,
  VocabStatusResponse,
  VocabToggleResponse,
  VocabRemoveResponse,
  VocabMasterResponse,
  VocabReviewSessionResponse,
  VocabReviewResult,
  VocabSessionSettleResult,
  PointsLeaderboardResponse,
  SiteLeaderboardPeriod,
} from '@jushuo/shared'

import {
  BASE_URL,
  CLOUD_ENV_ID,
  CLOUD_SERVICE,
  ENV_VERSION,
  PLATFORM,
  SDK_VERSION,
  TARGET,
  TRANSPORT,
} from '../../config'
/**
 * ⚠️ **单向依赖**：⭐ `store.ts` 只 import types 和 `@jushuo/shared` ✓
 *    ⇒ ⭐ 这里 import 它**不会形成循环** ✓✓
 */
import { applyProfile } from '../store'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ 云能力（wx.cloud.init）的结果 —— 由 app.ts 在 onLaunch 里记录。
 *
 * ⚠️⚠️ 为什么要记：云托管通道的失败**有两种长得很像的原因**，
 *    而它们的解法完全不同：
 *      ① 手机微信的**基础库太旧**（callContainer 要 2.23.0+）—— 报「undefined is not an object」；
 *      ② **wx.cloud.init 就没成功**（游客模式 / 未开通云能力）—— 报同一类看不懂的话。
 *    不把 init 的结果留下来，真机上报错时这两者无法区分 —— 而官方指引里
 *    这两个症状被归在同一条（基础库版本），照它去查就可能一路查错方向。
 *
 * ⚠️ 它必须住在**有状态、被外置**的模块里（见 build.mjs 的 SHARED_STATEFUL）：
 *    写在 config.ts 那种会被内联进每个页面的模块里，app.js 写的是它自己那份，
 *    页面读的是另一份 —— 症状是「明明记了，读出来永远是未执行」。
 */
let cloudInit: { ok: boolean; error: string } | null = null

/** app.ts 的 onLaunch 里调它 —— 成功失败都要调（见上面那段说明） */
export function markCloudInit(ok: boolean, err?: unknown): void {
  cloudInit = { ok, error: ok ? '' : String((err as Error)?.message ?? err ?? COPY.messages.common.unknownReason) }
}

/**
 * 云通道失败时**必须一起报出来**的几个事实，拼成一句话。
 *
 * ⚠️ 基础库版本排第一：真机上最常见的那条错（undefined is not an object）
 *    只有对着版本号才有意义 —— 2.23.0 是 callContainer 的门槛。
 */
export function containerDiag(): string {
  const init = cloudInit
    ? cloudInit.ok
      ? COPY.messages.lib.apiClient.containerDiag
      : COPY.messages.lib.apiClient.containerDiag2 + cloudInit.error
    : COPY.messages.lib.apiClient.containerDiag3
  return `${COPY.messages.lib.apiClient.containerDiag4}${SDK_VERSION} · ${PLATFORM} / ${ENV_VERSION}${COPY.messages.lib.apiClient.containerDiag5}${TARGET} · ${init}`
}

/** callContainer 这条通道根本不存在时的统一话术（含诊断） */
function noContainerHint(): string {
  return (
    COPY.messages.lib.apiClient.noContainerHint +
    COPY.messages.lib.apiClient.noContainerHint2 +
    COPY.messages.lib.apiClient.noContainerHint3 +
    '（' + containerDiag() + '）'
  )
}

/**
 * 「SDK 还没就绪」的判据 —— 官方封装里就是按这个字符串判断并等 300ms 重试的。
 * ⚠️ SDK 自己的原文是 "Cloud API isn't enabled"，但引号在不同版本里出现过
 *    ' 和 ’ 两种，所以用 isn'?t 兜住。
 */
const CLOUD_NOT_READY = /Cloud API isn'?t enabled|Cloud API is not enabled/i

let token = ''

export function setToken(t: string): void {
  token = t
  wx.setStorageSync('token', t)
}

/**
 * ⭐ 当前用户 id —— 上传路径要用（`audio/{句子id}/{uid}/{attemptId}.mp3`）。
 *
 * 服务端会校验路径里的 uid 必须等于发起请求的人，所以这个值只能来自服务端。
 * 唯一来源是全局 store 的 `userInfo.id`（「我是谁」只有一份）。
 *
 * ⚠️ 不要读 `storage['uid']`：那是第二份真相，会出现「`/me` 成功而 uid=0」，
 *    上传时只能报「还没拿到用户 id」。
 * ⚠️ 启动早期 store 还没 hydrate 就返回 0，**不要退回 storage**（那正是第二份真相）；
 *    调用方按「拿不到就早失败」处理（见 upload.ts）。
 * 依赖方向：store.ts 不 import 本文件，这里只单向读 `globalData`，不成环。
 */
export function getUserId(): number {
  try {
    const id = getApp()?.globalData?.userInfo?.id
    return typeof id === 'number' && id > 0 ? id : 0
  } catch {
    /* ⚠️ 极早期 getApp() 可能不可用 ⇒ 当成"还没有" */
    return 0
  }
}

function restoreToken(): string {
  if (!token) token = (wx.getStorageSync('token') as string) || ''
  return token
}

/**
 * 鉴权 header —— 给 wx.uploadFile 用。
 * ⚠️ wx.uploadFile 不走 request()，所以得把 header 单独暴露出去，
 *    否则本地上传会因为「未登录」被 401（而 API 调用却是好的，很难联想到一起）。
 */
export function authHeader(): Record<string, string> {
  const t = restoreToken()
  return t ? { Authorization: `Bearer ${t}` } : {}
}

/**
 * ⭐ 服务端回「你还没加入句拼」（403 `NOT_REGISTERED`）时的回调 —— 由 lib/auth 注册。
 *
 * ⚠️ 为什么是回调而不是直接 import store：这一层只管**传输**（拼路径 / 分类错误），
 *    不该认识全局状态；而"把本机过期的身份快照清掉"是 auth 的事。
 * ⚠️ 有了它，账号在服务端被删（清库 / 换环境）之后本机不会一直卡在"我加入过"：
 *    任意一次鉴权请求收到这个码，导航栏当场翻回「加入」。
 */
let onNotRegistered: (() => void) | null = null

export function setNotRegisteredHandler(fn: () => void): void {
  onNotRegistered = fn
}

interface RawResponse {
  statusCode: number
  data: unknown
}

/**
 * ⭐ 可重试的错误 —— 与「业务失败」严格区分开。
 *
 * ⚠️⚠️ 这不是"网络抖动的泛泛重试"，而是一个**实测到的确定现象**：
 *    微信云托管**缩容到 0** 之后，第一个请求会撞在实例启动窗口上，
 *    网关直接返回 **503**（nginx 的 HTML，不是我们的 JSON 信封）。
 *
 *    实测（dev 环境）：
 *      第 1 次 8 秒超时 → 拿到 503 HTML
 *      第 2 次 **6.2 秒** → 200，body 正常
 *      第 3 次 **0.2 秒** → 200
 *
 *    没有重试的后果是：**用户第一次打开小程序就是「句子加载失败」**，
 *    刷新一下就好 —— 但用户不会刷新第二次。
 */
class RetryableError extends Error {
  constructor(message: string, readonly statusCode?: number) {
    super(message)
    this.name = 'RetryableError'
  }
}

/**
 * ⭐ 服务端明确回答「这段音频正在打分」—— 它**不是失败**，是让你等一下再问。
 *
 * ⚠️ 为什么必须单独一个类型：它是一个 **4xx + 正常信封** 的响应，
 *    按现有规则会被当成「业务失败」直接抛给页面，于是用户看到「正在打分，请稍候」
 *    被当成错误弹出来 —— 而正确行为是**再等一会儿重试**（分数其实马上就好）。
 *
 *    这条分支之所以存在，是因为打分要 10–20 秒，而云托管 callContainer
 *    单次超时上限只有 15 秒：客户端先超时、服务端后完成是**常态**而非异常。
 */
class StillScoringError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StillScoringError'
  }
}

/**
 * ⭐ token 失效（HTTP 401）。
 *
 * 必须是上层能识别并补救的错误 —— 不能当普通错误抛给页面。
 * 否则 token 一失效，之后每个请求都 401，用户只看到「登录已过期」，
 * 除了杀掉小程序重进没有出路。
 *
 * 触发场景通常不是攻击，而是服务端重置了账号（换 token 密钥 / 清库 / 换环境）：
 * 旧 token 里的 userId 在库里已经不存在。
 */
class AuthExpiredError extends Error {
  /**
   * ⭐ 401 的**错误码** —— 客户端判「服务端明确说认不出我」就靠它
   *    （见 lib/auth.ts 的 isAuthError）。
   *
   * 服务端 401 带 `code`（AUTH_EXPIRED / AUTH_REQUIRED），这里兜底成同一个值。
   * 只认 401 这一条路径，其余错误码一律当「没问到」。
   * ⚠️ 判据统一用 isAuthError()，不要另写 `e.code === ...` 的判断。
   */
  code = 'AUTH_EXPIRED'

  constructor(code?: string) {
    super(COPY.messages.lib.apiClient.text)
    this.name = 'AuthExpiredError'
    if (code) this.code = code
  }
}

/**
 * ⭐⭐ 重试的**总预算**（毫秒）—— **包含每次请求本身的耗时**，不只是退避延迟。
 *
 * 没有总预算时，最坏耗时 = 5 × 15s 超时 + 19s 退避 ≈ **94 秒**；
 * 启动时登录 / 健康检查 / 拉内容两三个请求叠起来就是几分钟，
 * 表现是「每次加载都卡在环境检测」。
 *
 * 12 秒：冷启动约 6–7 秒（首次 503 快速返回、不占超时），留了余量；
 * 服务真挂了时也够让人看出是它坏了，而不是卡死。
 */
const RETRY_BUDGET_MS = 12_000

/**
 * ⭐ **启动预算** —— 只给「打开小程序时那几个请求」用，比默认预算宽。
 *
 * 云托管缩容到 0 之后，第一个请求是硬等的（30 秒级）；12 秒预算会掐掉它，
 * 用户看到「服务正在启动中，请再试一次」，而他其实只需要再等两秒。
 * 50s = 15s + 退避 + 15s + 退避 + 15s，能覆盖 30 秒级冷启动。
 *
 * 只给**入口类**请求（首屏那几个 + 从首页进朗读页时拉正文）；
 * 会话中的请求仍用默认 12 秒 —— 那时失败得越快越好。
 */
export const LAUNCH_BUDGET_MS = 50_000

/**
 * 重试节奏（毫秒，第 0 项是「立刻试第一次」）。
 * ⚠️ 各项之和要明显小于 RETRY_BUDGET_MS —— 预算是**总量**，延迟只是其中一部分。
 */
const RETRY_DELAYS_MS = [0, 700, 1500, 3000]

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** 判断 body 是不是我们的统一信封 */
function isEnvelope(body: unknown): boolean {
  return !!body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)
}

/**
 * 带业务码的接口错误。
 *
 * ⚠️ 为什么需要：服务端有些失败**不是「出错了」，而是正常业务分支** ——
 *    例如能量不足（429 + code:'ENERGY_EXHAUSTED'）。只传 message 的话，
 *    页面就没法按 `code` 给出对应提示与操作。
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly payload?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/**
 * 把两条通道的响应归一成同一种处理。
 *
 * ⚠️ 所有接口都必须用同一个信封 { ok: true, data } / { ok: false, error }，
 *    包括 /health。破例返回扁平结构会让客户端把 200 判成失败，
 *    前端症状和真实网络状况完全脱节。
 */
function handleResponse<T>(
  res: RawResponse,
  resolve: (v: T) => void,
  reject: (e: Error) => void,
): void {
  const body = res.data as ApiResult<T>
  if (res.statusCode === 401) {
    // ⚠️ 这里仍然清掉 token（它确实没用了），但**不再**直接把错误抛给页面 ——
    //    交给 request() 去重新登录一次（见 AuthExpiredError 的注释）。
    token = ''
    wx.removeStorageSync('token')
    // ⚠️ 把服务端给的 code 带上（它区分"凭据过期"与"没带凭据"，对界面是同一件事，
    //    但排查时能看出是哪一种）；没给就退回默认值
    reject(new AuthExpiredError((body as { code?: string })?.code))
    return
  }
  // ⚠️ 5xx，或者 2xx 但拿到的不是我们的信封 —— 两种都指向「还没打到我们的服务」，
  //    典型就是冷启动期间网关返回的 503 HTML。**只有这两种才重试**，
  //    业务失败（4xx + 正常信封）绝不能重试 —— 比如冷却 429，重试只会白烧额度。
  if (res.statusCode >= 500 || (res.statusCode < 400 && !isEnvelope(body))) {
    reject(new RetryableError(`HTTP ${res.statusCode}${COPY.messages.lib.apiClient.handleResponse}`, res.statusCode))
    return
  }

  if (body && typeof body === 'object' && 'ok' in body && body.ok) {
    resolve(body.data)
  } else {
    const failure = body as { error?: string; code?: string } | undefined
    // ⭐ 「正在打分」走可重试分支，不要报成错误
    if (failure?.code === 'SCORING') {
      reject(new StillScoringError(failure.error ?? COPY.messages.lib.apiClient.handleResponse2))
      return
    }
    reject(
      new ApiError(
        failure?.error ?? COPY.messages.common.requestFailed,
        failure?.code,
        failure as Record<string, unknown> | undefined,
      ),
    )
  }
}

/**
 * 通道 ①：wx.request —— 本地联调用。
 * 需要合法域名（开发时可勾「不校验合法域名」）。
 */
async function httpRequest<T>(path: string, options: RequestOptions): Promise<T> {
  /**
   * ⭐⭐ 鉴权路径在发请求前先确保「登录已经完成」。
   *
   * ⚠️⚠️ 启动时 app.onLaunch 的 login() 与首屏页面的请求是**并发**的：
   *    页面请求往往先跑，这时要么还没有 token、要么还是上一次的旧 token，
   *    于是首屏必然先吃一个 401（再靠自动重登补救）—— 控制台一片红，还白跑一轮。
   *    这里等同一个 loginInFlight，首屏就直接用刚签发的 token。
   * ⚠️ 只等 /api/user/*（鉴权路径）：公开路径（如 /api/articles）不该被登录拖慢。
   * ⚠️ /api/auth/* 自己就是登录，绝不能再等它，否则递归。
   */
  if (path.startsWith('/api/user/')) {
    if (!restoreToken() || loginInFlight) await login()
  }

  const t = restoreToken()
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE_URL + path,
      method: options.method ?? 'GET',
      data: options.data as never,
      timeout: Math.max(2_000, options.timeout ?? 60_000),
      header: {
        'Content-Type': 'application/json',
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      success: (res) => handleResponse<T>(res as unknown as RawResponse, resolve, reject),
      fail: (err) => reject(new Error(err.errMsg)),
    })
  })
}

/**
 * 通道 ②：wx.cloud.callContainer —— 云托管正式通道。
 *
 * ⭐ 免域名、免备案、不用配服务器域名，而且**不需要 token**：
 *    微信网关会注入 x-wx-openid，后端直接认这个身份（见 server 的 middleware/auth.ts）。
 *
 * ⚠️ 两个硬限制：
 *    ① timeout 上限 15 秒，写大了无效；
 *    ② 请求体上限 100KiB（超限报业务错误码 -606001）——
 *       所以音频必须走对象存储直传，这里只传 fileID。
 */
function containerRequest<T>(path: string, options: RequestOptions): Promise<T> {
  return new Promise((resolve, reject) => {
    // ⚠️ 两个前提，缺一个都会报「is not a function」这种没法排查的错：
    //    ① 基础库 ≥ 2.23.0（旧基础库没有 callContainer）
    //    ② app.onLaunch 里的 wx.cloud.init() 必须成功
    if (typeof wx.cloud?.callContainer !== 'function') {
      reject(new Error(noContainerHint()))
      return
    }

    /**
     * ⚠️⚠️ init 是**异步**的：onLaunch 里调完 wx.cloud.init() 之后立刻发请求，
     *    有那么一小段窗口 SDK 还没就绪，此时失败信息是「Cloud API isn't enabled」。
     *    官方给出的封装对这条**等 300ms 再试，最多 3 次**（见「调用云托管服务 / 微信小程序」的万能封装），
     *    我们照做 —— 否则症状是「首次打开偶发失败，再点一次就好」，
     *    而这会被误当成冷启动、去查完全不相干的方向。
     */
    let readyRetry = 0
    const call = (): void => {
      wx.cloud.callContainer({
        config: { env: CLOUD_ENV_ID },
        path,
        method: options.method ?? 'GET',
        header: {
          'Content-Type': 'application/json',
          'X-WX-SERVICE': CLOUD_SERVICE,
          ...(restoreToken() ? { Authorization: `Bearer ${restoreToken()}` } : {}),
        },
        data: (options.data ?? {}) as Record<string, unknown>,
        // ⚠️ 上限仍是 15 秒（云托管硬限制），但由调用方按剩余预算压小
        timeout: Math.min(15_000, Math.max(2_000, options.timeout ?? 15_000)),
        success: (res) => handleResponse<T>(res as unknown as RawResponse, resolve, reject),
        fail: (err) => {
          // ⚠️ 「还没初始化完」是**时机的错**，不是环境的错 —— 等一会儿再来（见上面 readyRetry 的说明）
          if (CLOUD_NOT_READY.test(err?.errMsg ?? '') && readyRetry < 3) {
            readyRetry++
            setTimeout(call, 300)
            return
          }
          reject(containerFailure(path, err))
        },
      })
    }
    call()
  })
}

/**
 * ⭐⭐ 云托管通道的失败**翻译** —— 把一句没法排查的话变成能动手的话。
 *
 * ⚠️⚠️ 为什么必须做这件事：真机上这条通道失败时，SDK 给的 errMsg 可能是
 *    **「undefined is not an object」** —— 它一个字都没提云托管，也没提版本，
 *    于是页面（index 的 error 卡片）原样把它显示出来，看起来像我们自己的代码炸了。
 *
 *    官方排查指引里这条症状是**成组**出现的（原文照抄）：
 *      「wx.cloud.callContainer is not a function / wx.cloud.connectContainer is not a function /
 *        fail underfined is not an object」→ 错误原因：**基础库版本太低**，
 *      解法是把基础库升到 2.23.0+，并在后台把「基础库最低版本设置」也设成 2.23.0+。
 *    （见 https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloudrun/src/development/call/faq.html）
 *
 * ⚠️ 刻意归成 **ApiError（不可重试）**：版本不够这种事重试四次只会白等六秒，
 *    报错却一模一样 —— 见 isTransportFailure 对 ApiError 的豁免。
 *    （其余失败仍然原样抛出，交给上层的冷启动重试去处理，只是把诊断拼在后面。）
 */
function containerFailure(path: string, err: { errMsg?: string }): Error {
  const raw = err?.errMsg || COPY.messages.lib.apiClient.containerFailure
  if (/undefined is not an object|is not a function|Cloud API isn't enabled|Cloud API is not enabled/i.test(raw)) {
    return new ApiError(
      COPY.messages.lib.apiClient.containerFailure2 + raw + COPY.messages.lib.apiClient.containerFailure3 +
        COPY.messages.lib.apiClient.containerFailure4 +
        COPY.messages.lib.apiClient.containerFailure5 +
        '（' + TARGET + ' · ' + path + ' · ' + containerDiag() + '）',
      'CONTAINER_UNAVAILABLE',
    )
  }
  // ⚠️ 其余失败照旧抛（保留 errMsg 原文，重试判据认的就是它），只把诊断附在后面
  return new Error(raw + '（' + path + ' · ' + containerDiag() + '）')
}

interface RequestOptions {
  /**
   * ⚠️ PUT / DELETE 也在这里（收藏那个开关就用它们）。
   *    wx.request 本身支持任意方法，这里放开类型就够了 ——
   *    上面两处透传（method: options.method ?? 'GET'）不需要改。
   */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  data?: unknown
  /**
   * 本次请求的超时上限（毫秒）。
   * ⚠️ 由 request() 按**剩余预算**动态压小 —— 保证「重试总耗时」不会失控。
   */
  timeout?: number
  /**
   * 整个请求（含全部重试）的时间预算，毫秒。默认 RETRY_BUDGET_MS（12 秒）。
   *
   * ⚠️ 慢接口**必须**显式调大，否则会在服务端干完活之前被自己掐断：
   *    打分是慢操作（一次讯飞评测约 9.8 秒，长句 15 秒以上），
   *    12 秒默认值会在「服务端马上返回」的那一刻超时，用户看到 request:fail timeout，
   *    而服务端其实已经把分打好了。
   */
  budgetMs?: number
  /**
   * 内部用：禁止「401 自动重登」。
   * ⚠️ 登录接口自己必须带上它，否则登录失败会递归地再触发一次登录。
   */
  noRelogin?: boolean
}

/**
 * ⭐ 带冷启动重试的请求。所有接口都走这里，所以重试逻辑只有一份。
 *
 * ⚠️ 只重试「没打到我们服务」的情况（见 handleResponse 与 RetryableError）：
 *    · 5xx / 非信封响应 —— 冷启动期间的网关 503
 *    · 传输层失败（超时、连接被拒）—— 冷启动的另一种表现
 *    业务失败（401 / 4xx + 信封）**一次都不重试**，直接抛给调用方。
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await requestWithRetries<T>(path, options)
  } catch (err) {
    // ⭐ 只有 token 失效这一种错误值得「重新登录 + 再试一次」。
    //    ⚠️ 重试时带上 noRelogin，保证**同一次请求最多重登一次** ——
    //       否则服务端真挂了（一直 401）会变成客户端疯狂打登录接口。
    if (err instanceof AuthExpiredError && !options.noRelogin) {
      console.warn('[api] 登录已失效，自动重新登录后重试：' + path)
      await relogin()
      return requestWithRetries<T>(path, { ...options, noRelogin: true })
    }
    /**
     * ⭐ 服务端说「库里没有我这一行」—— 本机那份"已加入"的快照已经过期
     *    （清库 / 换环境 / 账号被删）。交给 auth 清身份，界面翻回「加入」。
     *    ⚠️ 这里**不重试**：重试也不会凭空多出一行来 —— 建行只发生在加入页那一次。
     */
    if (err instanceof ApiError && err.code === 'NOT_REGISTERED') onNotRegistered?.()
    throw err
  }
}

/**
 * ⭐ 登录中 —— **并发调用共用同一个 Promise**。
 *
 * ⚠️⚠️ 两件事共用它，所以必须合并：
 *    · app.onLaunch 的启动登录；
 *    · 首屏页面的请求 —— 它们会在登录完成**之前**就发出去（页面 onLoad 不等 onLaunch 的
 *      异步登录）。不合并的话：要么同时打 N 次 wx.login + /api/auth/login（只有最后一次
 *      有效），要么页面拿着还没换上的旧 token 先撞一个 401，再靠自动重登补救。
 *      两者都表现为「控制台一片红、白跑一轮」。
 */
let loginInFlight: Promise<void> | null = null

export function login(): Promise<void> {
  if (!loginInFlight) {
    loginInFlight = doLogin().finally(() => {
      // ⚠️ 稍后才放开：同一次启动里的并发请求都复用这一次登录，别各自再打一遍
      setTimeout(() => {
        loginInFlight = null
      }, 2_000)
    })
  }
  return loginInFlight
}

/** ⭐ 401 的补救入口 —— 与启动登录共用同一个 Promise（见 login 的说明） */
function relogin(): Promise<void> {
  return login()
}

/**
 * ⭐ 把「重试到预算用尽」的底层错误翻译成**用户能动手**的一句话。
 *
 * 两条出口都必须走这里：循环内最后一次失败、预算耗尽前的 break。
 * 只在 lastAttempt 分支翻译的话，callContainer（单次上限 15s）下请求大多从 break 出去，
 * 用户看到的是原始 `request:fail timeout`，这段人话就成了死代码。
 */
function exhaustedError(e: Error, startedAt: number): ApiError {
  // ⚠️ 「重试到预算用尽」有两种完全不同的原因，**不能给同一句话**：
  //    ① 冷启动：请求根本没打到服务（服务端没有任何记录）
  //    ② 打分未完成：服务端正在跑评测，只是还没跑完
  //    把它们都说成「服务正在启动中」会让用户以为服务挂了、去重开小程序，
  //    而这恰恰是唯一不该做的动作（重开也不会更快）。
  const scoring = e instanceof StillScoringError
  return new ApiError(
    scoring
      ? COPY.messages.lib.apiClient.exhaustedError
      : COPY.messages.lib.apiClient.exhaustedError2,
    scoring ? 'SCORING' : 'COLD_START',
    {
      attempts: RETRY_DELAYS_MS.length,
      elapsedMs: Date.now() - startedAt,
      target: TARGET,
      lastError: e.message,
    },
  )
}

/** 带冷启动重试的请求主体 —— 401 的补救在 request() 那一层，这里不管 */
async function requestWithRetries<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let lastErr: Error | null = null

  const budget = options.budgetMs ?? RETRY_BUDGET_MS
  const startedAt = Date.now()

  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
    const delay = RETRY_DELAYS_MS[attempt] as number
    if (delay > 0) await sleep(delay)

    /**
     * ⚠️⚠️ **预算检查** —— 这是防「卡几分钟」的关键，且位置很讲究：
     *    放在**发起之前**，并且把剩余预算当作这次的超时上限。
     *    这样总耗时被硬压在 RETRY_BUDGET_MS 附近，而不是各次超时相加
     *    （没有它时的最坏情况是 5 × 15 秒 = 75 秒的白等）。
     */
    const remaining = budget - (Date.now() - startedAt)
    if (remaining <= 2_000) break

    // ⚠️ 只在「还有下一次机会」时才吞掉错误；最后一次必须原样抛出去
    const lastAttempt = attempt === RETRY_DELAYS_MS.length - 1

    /**
     * ⭐ 每一次尝试都记一行「耗时 + 第几次 + 累计 + 实际目标」。
     *
     * ⚠️⚠️ 加它的原因：真机上「慢」这个体感，无法从任何一层单独判断 ——
     *    可能是传输层（callContainer 本身的网关开销）、可能是实例冷启动、
     *    也可能是某个接口服务端确实慢。没有这行日志，只能靠猜。
     *    目标（TARGET）一并打出来，是为了立刻分清「打的是本机 Docker 还是 dev 云」。
     */
    const attemptStartedAt = Date.now()
    try {
      const attemptOptions: RequestOptions = { ...options, timeout: remaining }
      const result = await (TRANSPORT === 'container'
        ? containerRequest<T>(path, attemptOptions)
        : httpRequest<T>(path, attemptOptions))
      console.log(
        `[api] ← ${path} 成功 ${Date.now() - attemptStartedAt}ms（第 ${attempt + 1} 次，累计 ${Date.now() - startedAt}ms）→ ${TARGET}`,
      )
      return result
    } catch (err) {
      const e = err as Error
      const attemptElapsed = Date.now() - attemptStartedAt
      // ⚠️ AuthExpiredError 刻意**不在这里重试** —— 它是 request() 那一层的事，
      //    在那里重试之前会先重新登录。在这里当成普通传输失败重试，
      //    只会在同一个失效 token 上白撞三次。
      if (e instanceof AuthExpiredError) throw e
      const retryable =
        e instanceof RetryableError || e instanceof StillScoringError || isTransportFailure(e)
      if (!retryable || lastAttempt) {
        console.warn(
          `[api] ✗ ${path} 最终失败 ${attemptElapsed}ms（第 ${attempt + 1} 次，累计 ${Date.now() - startedAt}ms）→ ${TARGET}：${e.message}`,
        )
        // ⭐ 翻译成同一句人话 —— 与下面「预算耗尽」那条出口共用，见 exhaustedError()
        if (retryable && lastAttempt) throw exhaustedError(e, startedAt)
        throw err
      }
      lastErr = e
      console.warn(
        `[api] ✗ ${path} 第 ${attempt + 1} 次失败 ${attemptElapsed}ms（累计 ${Date.now() - startedAt}ms）→ ${TARGET}，将重试：${e.message}`,
      )
    }
  }

  /**
   * ⚠️⚠️ 走到这里说明**预算在发起下一次之前就被检查掐断了**（见上面的 break），
   *    而不是「循环正常跑完」。这正是 `callContainer` 冷启动的典型形态：
   *    请求挂在半路直到单次上限，剩余预算不够再发一次 —— 若不在这里翻译，
   *    上面那段人话就永远用不上（见 exhaustedError 的说明）。
   */
  if (
    lastErr &&
    (lastErr instanceof RetryableError || lastErr instanceof StillScoringError || isTransportFailure(lastErr))
  ) {
    throw exhaustedError(lastErr, startedAt)
  }
  throw lastErr ?? new Error(COPY.messages.common.requestFailed)
}

/**
 * 传输层失败（不是服务端给的业务错误）。
 *
 * ⚠️ 判据是「我们没有拿到任何 HTTP 响应」——wx.request / callContainer 在这种情况下
 *    走的是 fail 回调，errMsg 形如 "request:fail timeout"。
 *    冷启动期间连接被网关掐断也长这样，所以归入可重试。
 */
function isTransportFailure(e: Error): boolean {
  if (e instanceof ApiError) return false
  return /fail|timeout|超时|ECONN|ENOTFOUND|socket/i.test(e.message)
}

/**
 * ⭐ 打开即登录：wx.login → openid，无注册、无密码、无验证码。
 *
 * ⚠️ cloud 模式下身份由微信网关注入，不需要 token —— 但**仍然要取一次 uid**，
 *    因为上传音频的路径里必须带 uid（服务端会校验）。
 *    （早先这里只探了个健康检查，导致拿不到 uid，见 upload.ts。）
 */
/**
 * ⭐ wx.login 拿 code。
 *
 * ⚠️ 它现在有**两个**用途，所以抽出来：
 *    ① login() 换 token（本地 / 公网通道）
 *    ② 下单前换 session_key —— 虚拟支付的**用户态签名**要它，
 *       而线上主通道 callContainer **拿不到 session_key**（openid 由网关注入）。
 *    两处各写一遍的话，迟早有一处忘了处理失败分支。
 */
export function wxLoginCode(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    wx.login({
      success: (res) => resolve(res.code),
      fail: (err) => reject(new Error(err.errMsg)),
    })
  })
}

async function doLogin(): Promise<void> {
  if (TRANSPORT === 'container') {
    /**
     * ⚠️ 云托管通道下没有「登录」动作：openid 由微信网关在每一个请求上注入，
     *    所以这里不需要、也不该打任何请求。
     *
     * ⚠️ 不要在这里打 `/api/user/me`：服务端会顺手建号 = 打开小程序即注册。
     *    注册必须由用户显式发起（加入页 → `register()`）；authMiddleware 只查不建
     *    （见 middleware/auth.ts）。
     * ⚠️ uid 也不在这里设置：它只可能来自一次成功的 `/me` 或注册响应 ——
     *    未注册的人根本没有 uid。
     */
    return
  }

  const code = await wxLoginCode()
  const data = await request<{ token: string; user: { id: number } | null }>('/api/auth/login', {
    method: 'POST',
    data: { code },
    // ⚠️ 必须带：不然登录失败会递归地再触发一次登录，直到栈溢出
    noRelogin: true,
    // ⭐ 启动请求：给冷启动留够时间（见 LAUNCH_BUDGET_MS）
    budgetMs: LAUNCH_BUDGET_MS,
  })
  setToken(data.token)
  // ⚠️⚠️ `user` 可为 **null**：登录 ≠ 注册（2026-09 定）。
  //    还没加入句拼的人也能拿到 token（里面带的是凭据），但没有账号可回 ——
  //    这里**绝不能**再去 /me 或建号，那是回到"自动注册"。
  /**
   * ⚠️ 这里**不写全局 store**，两个理由：
   *    ① 响应里的 `user` 只有 `{ id, nickname }`（TokenResponse），
   *       而 `store.userInfo` 的口径是 `/me` 的完整返回体 —— 拿半个覆盖整份 = 第二份真相；
   *    ② 登录 ≠ 注册：没加入的人也能拿到 token，写进去会让 `hasJoined()` 变成 true。
   *
   * ⚠️ 不要在这里 `setUserId(...)`：uid 只来自成功的 `/me` 或注册响应；
   *    提交前 `ensureAuthed({ needProfile: true })` 会调 `/me`，上传时 uid 已经有了。
   */
  void data
}

/** 通用句库查询的参数（对应 `GET /api/articles` 的 querystring） */
export interface ArticleLibraryQuery {
  /**
   * ⭐ 句子搜索关键词（对应 `GET /api/articles?q=`）。
   * 原文或译文包含关键词；按空白分词后全部命中（AND），大小写不敏感。
   * 空串 / 不传 = 不筛。
   */
  q?: string
  /** 逗号分隔也行；数组会被拼成 `a,b`。**任一命中**（OR） */
  tags?: string | string[]
  /**
   * 难度档 0-3；**任一命中**。
   * ⚠️ 单个数字、逗号分隔的字符串、数组都收（实现里统一拼成 `a,b`）——
   *    browse 页只选一档，传单个数字最自然。
   */
  difficulty?: string | number | number[]
  /** `date`（默认，上线时间倒序）| `participants`（参与人数倒序） */
  sort?: 'date' | 'participants'
  /** 1..100，默认 50 */
  limit?: number
  /** 从第几条开始（翻页；默认 0）—— 无限滚动用 */
  offset?: number
}

/**
 * ⭐ **句库查询 / 搜索**（`GET /api/articles`）—— 按关键词 / 标签 / 难度筛选，
 *    按日期 / 参与人数排序。
 *
 * ⚠️ 公开接口：不需要鉴权，返回的也是纯句子数据。
 */
/**
 * ⭐ **全部标签 + 各自几篇**（`GET /api/tags`，公开）—— tags 页的名录。
 *
 * ⚠️ 排序由服务端定死（文章数降序 → 标签升序），端侧**不要**再排。
 * ⚠️ 搜索在端侧做：标签总量是几十个，本地过滤更快，也不用为每个输入字符发请求。
 */
/**
 * ⭐ 标准音的逐词时间戳（原声逐词高亮用）。
 * ⚠️ 没有这个文件时接口回 404 —— 调用方要**优雅退回**（按词长估算），不能把播放拦下。
 */

export function fetchTags(): Promise<TagsResponse> {
  return request<TagsResponse>('/api/tags')
}

export function fetchArticleLibrary(q: ArticleLibraryQuery = {}): Promise<ArticleListResponse> {
  const params: string[] = []
  const keyword = String(q.q ?? '').trim()
  if (keyword) params.push('q=' + encodeURIComponent(keyword))
  const tags = Array.isArray(q.tags) ? q.tags.join(',') : q.tags
  const difficulty = Array.isArray(q.difficulty) ? q.difficulty.join(',') : q.difficulty
  if (tags) params.push('tags=' + encodeURIComponent(tags))
  if (difficulty !== undefined && difficulty !== '') {
    params.push('difficulty=' + encodeURIComponent(String(difficulty)))
  }
  if (q.sort) params.push('sort=' + q.sort)
  if (q.limit !== undefined) params.push('limit=' + q.limit)
  if (q.offset !== undefined) params.push('offset=' + q.offset)
  return request<ArticleListResponse>('/api/articles' + (params.length ? '?' + params.join('&') : ''))
}

/**
 * ⭐⭐ **播放列表**（`GET /api/playlist`）—— 首页的下一批句子。
 *
 * ⚠️ 分页用 **cursor**（不是 offset）：同一个 `seed` 内顺序固定，翻页不串页。
 * ⚠️ 同一会话里 `seed` 必须**保持不变**（换 seed = 换一批，见首页的冷启动逻辑）。
 * `seenIds`：未注册用户本地最近浏览过的 id（逗号分隔，≤50）；服务端只读不写。
 * 登录用户也传了也会被服务端忽略。
 */
export function fetchPlaylist(q: {
  seed: string
  cursor?: string
  limit?: number
  tag?: string
  lockId?: string
  seenIds?: string
}): Promise<PlaylistResponse> {
  const params: string[] = ['seed=' + encodeURIComponent(q.seed)]
  if (q.cursor) params.push('cursor=' + encodeURIComponent(q.cursor))
  if (q.limit) params.push('limit=' + String(q.limit))
  if (q.tag) params.push('tag=' + encodeURIComponent(q.tag))
  if (q.lockId) params.push('lockId=' + encodeURIComponent(q.lockId))
  if (q.seenIds) params.push('seenIds=' + encodeURIComponent(q.seenIds))
  return request<PlaylistResponse>('/api/playlist?' + params.join('&'))
}

/**
 * ⭐ **上报「刷到 / 读完」**（鉴权）—— 下一次补货的推荐就靠它。
 *
 * ⚠️ 带 score = 读完了（会重算复习间隔）；只带 articleId = 只是刷到。
 * ⚠️ 失败静默：上报是**优化**，不该打断浏览（调用方 catch 掉）。
 */
export function reportArticleViews(items: { articleId: string; score?: number }[]): Promise<ViewReportResponse> {
  return request<ViewReportResponse>('/api/user/article-views', {
    method: 'POST',
    data: { items },
  })
}

/**
 * ⭐⭐ **上报播放行为**（鉴权）—— 播放量 / 完播率 / 停留时长的唯一来源。
 *
 * ⚠️ 与 `reportArticleViews` 分工：那条答"刷到/读完"，这条答"听了没、听了多久"。
 * ⚠️ 失败静默（调用方 catch）：行为统计是优化，不该打断播放。
 */
export function reportArticleEvents(items: ArticleEventItem[]): Promise<{ recorded: number }> {
  return request<{ recorded: number }>('/api/user/article-events', {
    method: 'POST',
    data: { items },
  })
}

/**
 * ⭐ **我在这条句子上的参与记录**（鉴权）—— 首屏今日卡的「已参与 / 最高分 / 按钮文案」。
 *
 * ⚠️ 服务端在没参与过时给 **data: null**（不是 404、也不是一条全 0 的记录）——
 *    0 分是合法成绩，两者不能混。
 */
export function fetchParticipation(articleId: string): Promise<ParticipationRecord | null> {
  return request<ParticipationRecord | null>('/api/user/participation/' + articleId)
}

/**
 * ⭐ **一条参与记录的详情**（公开）—— 从榜单点某一行进去看。
 *
 * ⚠️ `participationId` 就是 `participations.id`：`sha256(userId + ':' + articleId)` 的前 24 位
 *    （服务端派生，见 db/schema.ts）—— **整表重建后不变**，所以链接可以分享出去。
 * ⚠️ 记录不存在时服务端回 `data: null`（不是 404）。
 */
export function fetchParticipationDetail(
  participationId: string,
  audio = false,
): Promise<ParticipationRecord | null> {
  /** ⚠️ 录音默认不公开：只有分享链接带 audio=true 时公开详情才下发 audio */
  const q = audio ? '?audio=true' : ''
  return request<ParticipationRecord | null>('/api/participation/' + participationId + q)
}

/**
 * ⭐ **战绩卡的小程序码**（公开）—— 服务端用 `wxacode.get` 生成，返回图片 base64（`is_hyaline:true` 时是透明底 PNG）。
 *
 * ⚠️ 客户端必须把它写成**本地临时文件**再进 canvas：小程序的 canvas 不认 data URI，
 *    而 `<image src="data:...">` 与 canvas 的图片加载器是两套实现。
 * ⚠️ 失败（没配 WX_SECRET / 页面未发布 / 网络）⇒ 抛出人话，页面弹「暂时不能分享」。
 */
export function fetchParticipationWxacode(
  participationId: string,
  audio = false,
): Promise<WxacodeResponse> {
  /** ⚠️ audio=true 生成的码路径带 &audio=true；服务端返回透明底 PNG */
  const q = audio ? '?audio=true' : ''
  return request<WxacodeResponse>('/api/participation/' + participationId + '/wxacode' + q)
}

/**
 * ⭐ **金句卡的小程序码**（公开，prd §7.11b）—— path 是 `pages/index/index?articleId=<id>`。
 *
 * ⚠️ 与战绩卡同一个形状（base64），落盘逻辑也共用 `lib/share-qr.ts`。
 * ⚠️ 服务端按句子 id 缓存一天；客户端再按句子缓存一次，同句反复分享不重复下载。
 */
export function fetchArticleWxacode(articleId: string): Promise<WxacodeResponse> {
  return request<WxacodeResponse>('/api/article/' + articleId + '/wxacode')
}

/**
 * ⭐ 「我是谁」—— 昵称 / 头像 / 已征服句子数 / streak。
 *
 * ⚠️ 和 login() 分开，因为它们解决的是两件事：
 *    login()  解决「我凭什么发请求」（拿 token / uid，失败就是不能用）；
 *    fetchMe() 解决「我长什么样、战绩如何」（纯展示，失败只该少一个头像）。
 *    合成一个的后果是把「头像没取到」升级成「整个小程序用不了」。
 *
 * ⚠️ 容器通道下 login() 内部也调了一次同一个接口（它只要 id）——
 *    那一次是**必须**的（uid 拿不到就没法上传），这一次是顺带取展示数据。
 */
/**
 * ⭐ 「连战记录」—— 某个月的日历（哪天读了、哪天的缺口是解冻卡补的）。
 *
 * ⚠️ 日历排版要的三个数（首日 / 天数 / 首日是周几）**全部由服务端给**：
 *    端侧拿 'YYYY-MM-01' 去 new Date() 会按 UTC 解析，星期几可能差一天 ——
 *    而那种错在界面上只表现为"整月的格子整体错位"，很难看出来。
 *
 * @param month 'YYYY-MM'；不给就是服务端的这个月
 */
export function fetchStreakRecord(month?: string): Promise<StreakRecordResponse> {
  const q = month ? '?month=' + encodeURIComponent(month) : ''
  return request<StreakRecordResponse>('/api/user/streak-record' + q, { budgetMs: LAUNCH_BUDGET_MS })
}

/**
 * ⭐⭐ **补签** —— 断档之后花饼干把当前缺口填上（prd §7.8）。
 *
 * ⚠️⚠️ 服务端**补不成也返回 200**（`ok: false` 是正常业务结果，不是请求失败）——
 *    所以这里**不会抛**，调用方要自己看 `data.ok` 与 `data.reason` 再说人话。
 *    四个原因对应四句完全不同的话：
 *      already-read-today ⇒ 今天已经读过了（缺口要在读**之前**补）
 *      no-gap             ⇒ 没断档，不用补
 *      too-long           ⇒ 断太久 ⇒ **说成"重新开始"，别说失败**
 *      not-enough-cookies ⇒ 配合 shortfall 指向"去获取饼干"
 */
/**
 * ⭐ **吃饼干补充能量** —— 0.5 块换 1%，**一次补满到 100%**（服务端不接受数量）。
 *
 * ⚠️⚠️ `requestId` 必须由调用方生成、**按一次按钮只生成一个**：
 *    服务端拿它当两个账本的幂等键。随手传 Date.now() 的话，
 *    连点两下就是两个不同的 id ⇒ **白扣一次饼干**。
 *
 * ⚠️ 换不成也返回 200（`ok:false` 是业务结果，见服务端的说明）—— 这里不会抛。
 */
export function exchangeCookies(requestId: string): Promise<ExchangeResponse> {
  return request<ExchangeResponse>('/api/user/exchange', {
    method: 'POST',
    data: { requestId },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ **看激励视频补能量**（补多少由共享常量 `AD_ENERGY_REWARD` 决定，封顶到每日上限；
 *    规格 prd §7.7）。
 *
 * ⚠️ `requestId` 由调用方按**一次观看**生成，重试时**必须复用同一个**：
 *    服务端拿它当 `energy_ledger` 的幂等键 —— 换个 id 重试就是又发一次。
 *    ⭐ 这条性质正是「看完没到账」能安全补发的原因（见 pages/me/lib/ad-energy.ts 的待补发队列）。
 *
 * ⚠️ 发不成也返回 200（`ok:false` 是业务结果）—— 这里不会抛。
 */
export function claimAdEnergy(requestId: string): Promise<AdEnergyResponse> {
  return request<AdEnergyResponse>('/api/user/ad-energy', {
    method: 'POST',
    data: { requestId },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ **上报激励视频失败事件**（prd §7.7）—— 阶段 + 错误码，服务端分类落库。
 * 调用方 fire-and-forget（.catch 吞掉），上报失败不能影响用户看广告 / 发奖。
 */
export function reportAdEvent(input: AdEventInput): Promise<AdEventReportResponse> {
  return request<AdEventReportResponse>('/api/user/ad-events', {
    method: 'POST',
    data: input,
    budgetMs: 6_000,
  })
}

/**
 * ⭐ **我的饼干**：两个位置的余额 + 一页流水。
 *
 * @param before 游标 —— 传上一条的 id 就是翻更早的一页；不传 = 第一页
 *   ⚠️ 与能量页那份**同一个分页形状**（`?before` 游标、倒序）——
 *      两页的翻页行为必须一样，否则用户会以为其中一页坏了。
 */
/**
 * ⭐⭐ **领取这一把的饼干**（用户 2026-10 定：点开结果之后才入账）。
 *
 * ⚠️⚠️ 调用方要在**"结果被收起来"的每一条路上**都调它，不只是点那颗钮那一次 ——
 *    另一条路是"直接开始下一次录音"（那会清掉结果缓存）。
 *    只在点击时发放的话，走那条路的人**永远拿不到** ✗
 *    （他确实攻克了、规则也判了，只是没点那颗钮。）
 *
 * ⚠️ **幂等**：服务端靠账本的唯一键 + affectedRows 保证重复调用不会多发 ✓
 *    ⇒ 连点两下、或两条路都走到，也只会发一次 ✓
 */
export function confirmSubmission(submissionId: string): Promise<ClaimCookiesResponse> {
  return request<ClaimCookiesResponse>('/api/user/submissions/' + submissionId + '/confirm', {
    method: 'POST',
    // ⚠️ 这个 client 的约定是 data（不是 body）；没有参数也要给个空对象，
    //    否则 request() 不会带上 content-type，服务端解析不到 body
    data: {},
  })
}

export function fetchCookies(before?: number): Promise<CookiesResponse> {
  const q = before === undefined ? '' : '?before=' + before
  return request<CookiesResponse>('/api/user/cookies' + q, { budgetMs: LAUNCH_BUDGET_MS })
}

/** ⭐ 我的积分：总数 + 流水（分页，游标 = 上一条的 id）—— prd §7.6a */
export function fetchPoints(before?: number): Promise<PointsResponse> {
  const q = before === undefined ? '' : '?before=' + before
  return request<PointsResponse>('/api/user/points' + q, { budgetMs: LAUNCH_BUDGET_MS })
}

/** ⭐ 我的单词统计：读过的单词、累计次数、平均分（prd §7.15） */
export function fetchWordStats(): Promise<WordStatsResponse> {
  return request<WordStatsResponse>('/api/user/word-stats', { budgetMs: LAUNCH_BUDGET_MS })
}

export function makeUpStreak(): Promise<MakeupResponse> {
  return request<MakeupResponse>('/api/user/makeup', {
    method: 'POST',
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ **整段修复** —— `dates` 必须正好等于服务端 `streak-record` 里某个完整方案。
 * ⚠️ 修不成也返回 200（`ok:false` 是业务结果）；调用方看 `reason` 与 `shortfall`。
 */
export function repairStreak(dates: string[]): Promise<RepairResponse> {
  return request<RepairResponse>('/api/user/repair', {
    method: 'POST',
    data: { dates },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ 我的挑战记录（全部，按时间倒序）。
 * ⚠️ 它和 /api/user/me 一样属于「启动路径」—— 从用户面板点进来，
 *    冷启动时同样会等，所以给同一份宽预算。
 */

export interface ParticipationsQuery {
  /** 每页条数；服务端默认 20、上限 50 */
  limit?: number
  /** 非负整数，默认 0；下一页 = `offset + 本页条数`（响应里的 total 是总数） */
  offset?: number
}

/**
 * ⭐ 参与场次（一句 = 一场，最近参与的在前）—— 按 offset 分页。
 * ⚠️ 与 fetchChallenges 的区别：那个是**每一次提交**，这个是**每一句的汇总**
 *    （次数 / 最高 / 最低 / 名次）。两者服务端各一条 SQL，别互相拼。
 */
export function fetchParticipations(q: ParticipationsQuery = {}): Promise<ParticipationsResponse> {
  const params: string[] = []
  if (q.limit !== undefined) params.push('limit=' + q.limit)
  if (q.offset !== undefined) params.push('offset=' + q.offset)
  const path = '/api/user/participations' + (params.length ? '?' + params.join('&') : '')
  return request<ParticipationsResponse>(path, { budgetMs: LAUNCH_BUDGET_MS })
}

/**
 * ⭐ 能量：余额 + 流水（me/energy 页）。
 *
 * ⚠️ 余额是服务端**先做过每日补足**再给的，端侧拿到的就是「现在真能用几点」，
 *    所以页面不需要自己算「今天补过了没有」。
 * ⚠️ 流水用**游标**翻页（before = 上一条的 id），不是 offset ——
 *    见服务端 routes/user.ts 的说明。
 *
 * @param before 上一页最后一条的 id；不给就是第一页
 */
export function fetchEnergy(before?: number): Promise<EnergyResponse> {
  const q = before ? '?before=' + before : ''
  return request<EnergyResponse>('/api/user/energy' + q, { budgetMs: LAUNCH_BUDGET_MS })
}

/**
 * ⭐ 商店商品（充值卡片）。
 *
 * ⚠️ 价格**只从服务端拿**，端侧一份都不写死：小程序审核要 1–3 天，
 *    把价格绑在发版上，促销 / 调价就废了（见 docs/design/payment-and-purchase.md §2.4）。
 * ⚠️ 每件商品带 `sellable`：没配道具 / 已下架时端侧**置灰**，
 *    而不是让用户点了才失败。
 */
export function fetchShopGoods(): Promise<ShopGoodsResponse> {
  return request<ShopGoodsResponse>('/api/user/shop/goods', { budgetMs: LAUNCH_BUDGET_MS })
}

/**
 * ⭐ 下单，拿回签好名的 payData。
 *
 * ⚠️⚠️ 这里**一定要顺手带一个 wx.login 的 code**：
 *    下单需要用户态签名（要 session_key），而线上主通道 callContainer
 *    **根本没有 session_key**（openid 是网关注入的）。
 *    一次带上去，服务端顺手换一次并存库 —— 用户看不到「请重新登录」这种中间态。
 * ⚠️ wx.login 失败也不直接放弃：库里可能已经有可用的 session_key，
 *    让服务端自己判（它回 409 NEED_SESSION 才是真的没有）。
 */
/**
 * ⭐⭐ **主动查单**（`POST /api/user/shop/orders/{outTradeNo}/check`）
 *
 * ⚠️ 为什么需要它（⭐ 用户 2026-10-09 报的"支付了一笔，毫无反应"✓）：
 *    发货原本只等【微信推送】✗ —— 而推送**本机根本收不到** ✓
 *    （⭐ 推送地址填的是云托管域名 ✓），线上也会丢 ✓
 *    ⇒ ⚠️ 订单永远停在 pending ⇒ **能量不到账** ✓
 *
 * ⭐ 端侧在"等货"的那几秒里调它 ⇒ ⭐ 服务端替我们去微信问一趟 ✓
 *    ⇒ ⭐ 付了就自己发货 ✓✓
 *
 * ⚠️ 它**不会报"没付款"** ✗ —— ⭐ 一律成功 ✓
 *    （⭐ 用户刚拉起支付、微信还没落账是正常的中间态 ✓）
 *    ⇒ ⭐ `delivered=false` 就继续轮询余额 ✓
 */
export function checkShopOrder(
  outTradeNo: string,
): Promise<{ delivered: boolean; amount: number }> {
  return request<{ delivered: boolean; amount: number }>(
    '/api/user/shop/orders/' + encodeURIComponent(outTradeNo) + '/check',
    { method: 'POST', budgetMs: LAUNCH_BUDGET_MS },
  )
}
export async function createShopOrder(
  goodsCode: string,
  /**
   * ⭐ 饼干充值的数量（100 的整数倍）—— 只有 `kind === cookies` 的商品用；
   *    无限能量包不传（`goods.amount` 就是固定天数）。
   * ⚠️ 传的只是数量，**金额由服务端算**（按 goods 锚点 × 数量；不信端侧金额）。
   */
  quantity?: number,
): Promise<ShopOrderResponse> {
  const code = await wxLoginCode().catch(() => '')
  /**
   * ⭐⭐ **必须告诉服务端"我是什么平台"** ✗（⭐ 2026-10-09 实测踩到 ✓）
   *
   *    ⚠️ 官方 SDK：⭐「platform 与应用 id 有关，
   *      ⚠️ **默认值：android 安卓平台**」✓
   *    ⚠️ 而设备路由完全不同 ✗：⭐ **Android/鸿蒙/Windows ⇒ 微信支付 ·
   *      iOS ⇒ Apple 支付** ✓
   *    ⇒ ⚠️ 不传的话 iOS 的单被建在安卓渠道下 ✗
   *      ⇒ ⭐ **钱扣了、查不到、能量不到账** ✓✓（⭐ 用户那 ¥1 就是这么没的 ✓）
   *
   * ⚠️ 取值就是 `wx.getDeviceInfo().platform`：
   *    `android` / `ios` / `windows` 等支付支持平台。
   * ⚠️ 取不到时**兜底成 android** ✗ —— ⚠️ 那是官方默认值 ✓
   *    （⭐ 总比不传导致后端 400 好；⭐ 而真机一定能取到 ✓）
   */
  let platform = 'android'
  try {
    platform = wx.getDeviceInfo().platform || platform
  } catch {
    /* ⚠️ 老基础库没有 getDeviceInfo ⇒ 用默认值 ✓ */
  }
  return request<ShopOrderResponse>('/api/user/shop/order', {
    method: 'POST',
    data: { goodsCode, code, platform, ...(quantity === undefined ? {} : { quantity }) },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}



/**
 * ⭐ **这一句我收藏了吗** —— `GET /api/user/favorited?articleId=`（鉴权）。
 *
 * ⚠️⚠️ 它与「我在这句上的战绩」**是两条互不相干的查询**（用户 2026-09 定）：
 *    收藏与参与无关 —— **没读过也能收藏**。所以它既不在
 *    `/api/user/participation/{articleId}` 的响应里（那条对"没读过"回 null），
 *    也不该由"战绩"接口顺带回答。
 * ⚠️ 于是一次只问一句（竞技场页的一次性状态，不进 store、不需要缓存）。
 */
export function fetchFavorited(articleId: string): Promise<boolean> {
  return request<FavoritedResponse>(
    '/api/user/favorited?articleId=' + encodeURIComponent(articleId),
    { budgetMs: LAUNCH_BUDGET_MS },
  ).then((r) => r.favorited)
}

/**
 * ⭐ **这几句各被多少人收藏** —— `GET /api/stats/favorite-count?ids=`（**公开**）。
 *
 * ⚠️ 与参与统计（fetchArticleStats）**同形同源**：都是按 ids 批量、都零值补齐 ——
 *    两句话并排放在 `/api/stats` 下（用户 2026-09 定）。
 * ⚠️ 它**不需要身份**（答的是"大家"）—— 别把它和 `fetchFavorited`（答"我"，要身份）混：
 *    那两个连路径前缀都不同（`/api/stats` vs `/api/user`）。
 */
export function fetchFavoriteCounts(ids: string[]): Promise<ArticleFavoriteCountsResponse> {
  const list = [...new Set(ids.filter((id) => !!id))]
  if (list.length === 0) return Promise.resolve({ items: [] })
  return request<ArticleFavoriteCountsResponse>(
    '/api/stats/favorite-count?ids=' + encodeURIComponent(list.join(',')),
    { budgetMs: LAUNCH_BUDGET_MS },
  )
}

/** ⭐ 我的订单（订单中心页）：游标 = 上一页最后一条 payments.id */
export function fetchOrders(before?: number): Promise<UserOrdersResponse> {
  const q = before !== undefined && before > 0 ? '?before=' + encodeURIComponent(String(before)) : ''
  return request<UserOrdersResponse>('/api/user/orders' + q, { budgetMs: LAUNCH_BUDGET_MS })
}

/** ⭐ 审核账号密码登录：成功后把 token 与完整 /me 写进本地；失败抛 ApiError */
export async function reviewLogin(input: { username: string; password: string }): Promise<MeResponse> {
  const data = await request<TokenResponse>('/api/auth/review-login', {
    method: 'POST',
    data: input,
    noRelogin: true,
    budgetMs: LAUNCH_BUDGET_MS,
  })
  setToken(data.token)
  return fetchMe()
}

/**
 * ⭐ **这几句各被播了多少次 / 完播率多少** —— `GET /api/stats/play?ids=`（**公开**）。
 *
 * ⚠️ 口径是**行为事件**（真的出声），不是"刷到"；`rate` 为 null = **还没人播过**
 *    （与"完播率 0%"不是一回事，端侧要分开显示）。
 * ⚠️ 与参与 / 收藏统计同形同源：按 ids 批量、零值补齐、都放在 `/api/stats` 下。
 */
export function fetchPlayStats(ids: string[]): Promise<ArticlePlayStatsResponse> {
  const list = [...new Set(ids.filter((id) => !!id))]
  if (list.length === 0) return Promise.resolve({ items: [] })
  return request<ArticlePlayStatsResponse>('/api/stats/play?ids=' + encodeURIComponent(list.join(',')), {
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ 我在某一句上的历史挑战（逐次，最近在前）—— 朗读页下方那一段历史。
 *
 * ⚠️ 路径挂在「参与」资源下：一次参与 = (我, 这一句)，逐次提交是它的子资源。
 *    形状必须是 `/api/user/participation/{articleId}/submissions`；
 *    客户端调用路径由 api-contract-guard 盯着，别手改成别的形状。
 * ⚠️ 只回有结论的那几次（scored / failed，见 shared 的 ParticipationSubmissionItem）。
 */
export function fetchParticipationSubmissions(articleId: string): Promise<ParticipationSubmissionsResponse> {
  return request<ParticipationSubmissionsResponse>(
    '/api/user/participation/' + encodeURIComponent(articleId) + '/submissions',
    { budgetMs: LAUNCH_BUDGET_MS },
  )
}

/**
 * ⭐ 收藏 / 取消收藏**一个句子**（鉴权）。
 *
 * ⚠️ 服务端两头都**幂等**（重复收、取消没收藏过的都算成功）⇒ 端侧可以乐观更新：
 *    先改界面，失败了再翻回来（见竞技场页的 onToggleFavorite）。
 */
export function setFavorite(articleId: string, on: boolean): Promise<{ articleId: string; favorited: boolean }> {
  return request<{ articleId: string; favorited: boolean }>('/api/user/favorites/' + articleId, {
    method: on ? 'PUT' : 'DELETE',
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/** ⭐ 我的收藏列表（按收藏时间倒序） */
export function listFavorites(): Promise<FavoritesResponse> {
  return request<FavoritesResponse>('/api/user/favorites', { budgetMs: LAUNCH_BUDGET_MS })
}

/* ------------------------------------------------------------------ */
/* ⭐ 词典与生词本（prd §7.12）                                        */
/* ------------------------------------------------------------------ */

/**
 * 查一个词（服务端查库 → 有道 → 写库；查不到就回 entry: null）。
 *
 * ⚠️ `entry: null` 是正常结果（词典里没这个词），不是错误 —— 调用方据此说人话。
 * ⚠️ 它是**公开**接口：未加入也能查词（和看句子一样）。
 */
export function lookupDict(word: string): Promise<DictLookupResponse> {
  return request<DictLookupResponse>('/api/dict/' + encodeURIComponent(word), {
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/** 生词本汇总（用户面板红点只拉这个） */
export function fetchVocabSummary(): Promise<VocabSummaryResponse> {
  return request<VocabSummaryResponse>('/api/user/vocab/summary', { budgetMs: LAUNCH_BUDGET_MS })
}

/** 这个词在不在我的生词本里 */
export function fetchVocabStatus(word: string): Promise<VocabStatusResponse> {
  return request<VocabStatusResponse>(
    '/api/user/vocab/status?word=' + encodeURIComponent(word),
    { budgetMs: LAUNCH_BUDGET_MS },
  )
}

/** 我的生词本（到期 → 以后到期 → 已掌握） */
export function listVocab(): Promise<VocabListResponse> {
  return request<VocabListResponse>('/api/user/vocab', { budgetMs: LAUNCH_BUDGET_MS })
}

/** 加入生词本（幂等）—— 只传单词；查词失败时服务端回 404，端上说人话 */
export function addVocabWord(word: string): Promise<VocabToggleResponse> {
  return request<VocabToggleResponse>('/api/user/vocab', {
    method: 'POST',
    data: { word },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/** 移出生词本（幂等） */
export function removeVocabWord(word: string): Promise<VocabRemoveResponse> {
  return request<VocabRemoveResponse>('/api/user/vocab/' + encodeURIComponent(word), {
    method: 'DELETE',
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/** 标记 / 取消「已掌握」 */
export function setVocabMastered(word: string, mastered: boolean): Promise<VocabMasterResponse> {
  return request<VocabMasterResponse>(
    '/api/user/vocab/' + encodeURIComponent(word) + '/master',
    { method: 'POST', data: { mastered }, budgetMs: LAUNCH_BUDGET_MS },
  )
}

/** 取一次复习会话（已到期的未掌握词里 dueAt 最早的前 20 个；无 24h 小考冷却） */
export function fetchVocabReview(): Promise<VocabReviewSessionResponse> {
  return request<VocabReviewSessionResponse>('/api/user/vocab/review', { budgetMs: LAUNCH_BUDGET_MS })
}

/** 提交一次复习答案（对错由服务端判；积分在整场结束后统一结算） */
export function submitVocabReview(
  word: string,
  chosen: string,
  elapsedMs: number,
  /** ⭐ 幂等键：同一张卡的所有重试复用同一个值（重试不会重复推进曲线） */
  attemptId: string,
  /** ⭐ 整场复习的 id（结算时按它一次性下发积分） */
  sessionId: string,
): Promise<VocabReviewResult> {
  return request<VocabReviewResult>(
    '/api/user/vocab/' + encodeURIComponent(word) + '/review',
    {
      method: 'POST',
      data: { chosen, elapsedMs, attemptId, sessionId },
      budgetMs: LAUNCH_BUDGET_MS,
    },
  )
}

/**
 * ⭐ **整场复习结束后结算积分**（完成后一次性下发，不发饼干）。
 *
 * ⚠️ 幂等：同一个 `sessionId` 重复调用返回上一次的金额（超时重试不会多发）。
 * ⚠️ `earned: 0` 时**不弹 flashies** —— 没拿到就不显示（prd §7.6）。
 */
export function settleVocabReview(sessionId: string): Promise<VocabSessionSettleResult> {
  return request<VocabSessionSettleResult>('/api/user/vocab/review/settle', {
    method: 'POST',
    data: { sessionId },
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/** 「这一句的参与记录」查询参数（对应 `GET /api/articles/{id}/participations`） */
export interface ArticleParticipationsQuery {
  /** `time`（默认，最新参与时间倒序）| `score`（最高分倒序 = **榜单**） */
  sort?: 'time' | 'score'
  /** 1..100，默认 20 */
  limit?: number
  /** 非负整数，默认 0；下一页 = `offset + 本页条数`（响应里的 total 是总数） */
  offset?: number
}

/**
 * ⭐⭐ 某一句的参与记录（`GET /api/article/{id}/participations`，公开）。
 *
 * 一条句子的数据分开取，不要合成一条「大而全」的接口：
 *   · 句子数据 → [fetchArticleContent]（`/api/article/{id}`，端侧会话级缓存）
 *   · 参与者 / 榜单 → 这一条（`sort=score` 是榜单，`sort=time` 是「最近谁来过」）
 *   · 参与统计 → [fetchArticleStats]（`/api/stats/participation`）
 *   · 我的参与 → [fetchParticipation]（`/api/user/participation/{articleId}`）
 *   · 我的收藏 → [fetchFavorited]（`/api/user/favorited`）
 *
 * ⚠️ 它挂在句子的子资源下（单数根 `/api/article`）：详情 / 榜单 / 参与者都是
 *    「这一句」的子集。与句子无关的聚合统计在 `/api/stats/*`（按 ids 批量、零值补齐）。
 * ⚠️ 每行都带 `rank`：按最高分算的全局名次，与 sort 无关；`total` 是参与者总数。
 */
export function fetchArticleParticipations(
  articleId: string,
  q: ArticleParticipationsQuery = {},
): Promise<ArticleParticipationsResponse> {
  const params: string[] = []
  if (q.sort) params.push('sort=' + q.sort)
  if (q.limit !== undefined) params.push('limit=' + q.limit)
  if (q.offset !== undefined) params.push('offset=' + q.offset)
  const path = '/api/article/' + encodeURIComponent(articleId) + '/participations'
  return request<ArticleParticipationsResponse>(path + (params.length ? '?' + params.join('&') : ''), {
    budgetMs: LAUNCH_BUDGET_MS,
  })
}

/**
 * ⭐ **我在这句点过赞的参与记录 id**（鉴权）—— 排行榜卡片据此标「已赞」。
 * ⚠️ 「我赞没赞」只在鉴权接口给：公开的榜单行只带 likeCount（谁看都一样）。
 */
export function fetchMyParticipationLikes(articleId: string): Promise<MyParticipationLikesResponse> {
  return request<MyParticipationLikesResponse>(
    '/api/user/participation-likes?articleId=' + encodeURIComponent(articleId),
  )
}

/**
 * ⭐ **参与点赞 / 取消**（鉴权）—— 赞的是参与记录，不是 submission。
 * PUT 点赞 / DELETE 取消，都幂等；返回这次请求之后的权威 likeCount。
 */
export function setParticipationLike(
  participationId: string,
  liked: boolean,
): Promise<ParticipationLikeResponse> {
  return request<ParticipationLikeResponse>(
    '/api/user/participation-likes/' + encodeURIComponent(participationId),
    { method: liked ? 'PUT' : 'DELETE' },
  )
}

/**
 * ⭐⭐ **参与统计**（`GET /api/stats/participation?ids=a,b,c`，公开）—— 批量。
 *
 * 用户 2026-09 定的结构（L1 解耦）：人数 / 最高 / 最低**不挂在句子卡片上** ——
 * 它是 `participations` 的聚合派生值，每次现算。列表页拿这一屏的 id 调**一次**
 * 这个接口，再按 articleId 合并（见 lib/stats.ts 与 store 的 articleStats）。
 *
 * ⚠️ 服务端按请求的 ids **零值补齐**（没人参与 ⇒ `participantCount: 0`），
 *    所以调用方可以直接按 id 取。
 */
export function fetchArticleStats(ids: string[]): Promise<ArticleStatsResponse> {
  const list = [...new Set(ids.filter((id) => !!id))]
  if (list.length === 0) return Promise.resolve({ items: [] })
  return request<ArticleStatsResponse>(
    '/api/stats/participation?ids=' + encodeURIComponent(list.join(',')),
    { budgetMs: LAUNCH_BUDGET_MS },
  )
}

/**
 * ⭐ **我关注的人里跟读过这几句的人**（`GET /api/user/followee-readers?ids=`，**鉴权**）——
 * player「飞等N人跟读」的点名数据（只返回最后参与的那一位关注者昵称）。
 *
 * ⚠️ 与 `fetchArticleStats` 分开、也**不混进公开统计**：它按观看者算（关注关系），
 *    匿名不可调；按 ids 批量（≤100）、最多返回两个昵称；没人的句子回 []。
 * ⚠️ 只有已加入用户才调（`lib/stats.ts` 里判断）—— 未注册调它会 403。
 */
export function fetchFolloweeReaders(ids: string[]): Promise<FolloweeReadersResponse> {
  const list = [...new Set(ids.filter((id) => !!id))]
  if (list.length === 0) return Promise.resolve({ items: [] })
  return request<FolloweeReadersResponse>(
    '/api/user/followee-readers?ids=' + encodeURIComponent(list.join(',')),
    { budgetMs: LAUNCH_BUDGET_MS },
  )
}

/**
 * ⭐ **经验排行榜**（`GET /api/leaderboards/points`，公开）——
 *    分类面板「经验排行榜」页的日榜 / 周榜 / 月榜 / 总榜，按用户经验排序。
 *    `period` 缺省为 `total`（全部时间累计）；周榜是北京时间本周一 00:00 起。
 */
export function fetchPointsLeaderboard(
  period: SiteLeaderboardPeriod = 'total',
  limit = 50,
): Promise<PointsLeaderboardResponse> {
  return request<PointsLeaderboardResponse>(
    '/api/leaderboards/points?period=' + period + '&limit=' + limit,
  )
}

export function fetchMe(): Promise<MeResponse> {
  // ⚠️ 它也承担启动时的「我是谁」（见 lib/join.ts 的 refreshMe），同样给足预算；
  //    用户面板里那次刷新失败只是拿旧数据，多等几秒也无害。
  return request<MeResponse>('/api/user/me', { budgetMs: LAUNCH_BUDGET_MS }).then((me) => {
    /**
     * ⭐⭐ **拿到 `/me` 就顺手把 uid 存下来** ✗（⭐ 2026-10-10 修 ✓）
     *
     * ## ⚠️⚠️ 为什么必须在这里补
     *
     *    ⭐ `uid` 是上传路径的必需段（⭐ `audio/{句子}/{uid}/{attemptId}.mp3` ✓）
     *    ⚠️ 而它**只在这两处**被写过 ✗：
     *      ⭐ ① `register()` —— ⭐ 加入页按「确认加入」那一刻 ✓
     *      ⭐ ② `login()` —— ⚠️ **且只在响应里 `user` 不为 null 时** ✓
     *         （⭐ `client.ts:739` 的注释：⭐「⚠️⚠️ `user` 可为 **null**：
     *            ⭐ **登录 ≠ 注册**」✓）
     *
     *    ⇒ ⚠️ **一个"已加入"的老用户，如果那一次 `login()` 回的是 `user: null`** ✗
     *      ⇒ ⭐ **`uid` 永远是 0** ✓
     *      ⇒ ⚠️ 上传音频时 `getUserId()` 是 0 ⇒ ⭐ **报「还没拿到用户 id」** ✓✓
     *      ⇒ ⭐ **而 `/me` 明明成功返回了 `id`，只是没人把它存下来** ✓✓✓
     *
     *    ⚠️ **这不是"自动建号"** ✗ —— ⚠️ `client.ts:720` 那条注释禁止的是
     *       "拿不到 user 就去 `/me` 或建号"✗；⭐ 而这里 `/me` **已经成功了** ✓
     *       ⇒ ⭐ **只是把服务端权威告诉我们的 id 记住** ✓✓
     *    ⭐ 一处修好所有路径：⭐ `ensureAuthed({ needProfile: true })` 最终也会走到这里 ✓
     */
    /**
     * ⭐⭐ **`/me` 是「我是谁」的权威来源 ⇒ 拿到就写进全局 store** ✗（⭐ 2026-10-10 ✓）
     *
     *    ⚠️ 这一步【必须有】✗ —— ⚠️ 否则 store 的 `userInfo` 只在
     *       "打开用户面板 / 改资料"（⭐ `user-sheet` / `profile-form` ✓）时才被填 ✓
     *       ⇒ ⭐ 而 `getUserId()` 现在只认 store ⇒ ⚠️ **会一直是 0** ✓✓
     *    ⭐ 放在这里，`ensureAuthed({ needProfile: true })` 那条路也会经过 ✓✓
     */
    if (me && typeof me.id === 'number' && me.id > 0) applyProfile(me)
    return me
  })
}

/**
 * ⭐ 保存头像 / 昵称 —— 小程序「头像昵称填写能力」的落地口。
 *
 * ⚠️ avatarUrl 传的是**云存储 fileID**（cloud://…/avatars/…），不是临时路径：
 *    临时路径（wxfile:// 或 http://tmp/…）在本机之外根本不存在，
 *    存进库里只会得到一张永远加载不出来的图。
 *    上传由调用方先做（见 pages/join/join.ts），这里只负责落库。
 */
export function saveProfile(input: ProfileUpdate): Promise<ProfileUpdateResponse> {
  return request<ProfileUpdateResponse>('/api/user/profile', {
    method: 'POST',
    data: input,
  })
}

/**
 * ⭐ 设置某一句的已采纳录音是否允许别人在榜单收听（PRD §7.17）。
 * 只影响榜单点听；带语音分享的卡片回流不受影响；本人仍能回听。
 */
export function setRecordingVisibility(
  articleId: string,
  showRecording: boolean,
): Promise<RecordingVisibilityResponse> {
  return request<RecordingVisibilityResponse>(
    '/api/user/participation/' + encodeURIComponent(articleId) + '/recording-visibility',
    {
    method: 'POST',
    data: { showRecording },
    },
  )
}

/**
 * ⭐⭐⭐ **注册**（`POST /api/auth/register`）—— 全站**唯一**会创建账号的调用。
 *
 * ⚠️⚠️ 它只能出现在一个地方：用户在「加入句拼」页按下「确认加入」那一下
 *    （见 components/profile-form）。**任何"顺手调一下确保有账号"的用法都是错的** ——
 *    那正是 2026-09 取消掉的「自动注册」（用户原话：注册不能做成自动的）。
 *
 * ⚠️ 它挂在公开前缀 `/api/auth/*` 下（不能挂 `/api/user/*`：那条路上的
 *    authMiddleware 会因为"还没注册"直接 403，注册请求根本到不了）。
 *    所以 http 通道要自带 token：这里先确保登录过一次（容器通道不需要）。
 *
 * ⚠️ 返回**完整的「我是谁」**（与 /me 同一个形状）—— 端侧当场 applyProfile 落 store，
 *    不必"存完再查一次"（那会把"加入成功"又赌一次网络）。
 */
export async function register(input: ProfileUpdate): Promise<MeResponse> {
  if (TRANSPORT !== 'container' && !restoreToken()) await login()
  const me = await request<MeResponse>('/api/auth/register', {
    method: 'POST',
    data: input,
    budgetMs: LAUNCH_BUDGET_MS,
  })
  // ⭐ uid 是上传路径的必需段（audio/{句子}/{uid}/…）—— 注册成功这一刻才第一次有了它
  applyProfile(me)
  return me
}

/**
 * 提交检测。
 *
 * ⭐ 传的是**音频在对象存储里的路径**，不是音频本身 —— 请求体极小，
 *    避开云托管 callContainer 那 100KiB 的请求体上限。
 *
 * ⚠️ 服务端会校验路径里的 uid 段必须等于当前用户，所以不能改成传别的 key。
 */
/**
 * ⭐ 提交检测 —— **服务端同步打分，直接回成绩单**（2026-12-04 改）。
 *
 * ⚠️⚠️ 为什么要改成同步：**无效的提交不该留下任何记录**。旧链路是
 *    「先落一行 `scoring` → 异步打分 → 判无效再删」，而用户指出这不对。
 *    现在服务端在**建行之前**就把音频送去讯飞、算出成绩单并判定合法性：
 *      · 不合法（乱读 / 环境太吵 / 内容不符）⇒ **400 + code**，一行都不写；
 *      · 合法 ⇒ 落库即 `scored`，响应里带着 result。
 *    ⇒ 端侧提交后**不需要轮询**；只有「幂等命中一条仍在 scoring 的老数据」才轮询。
 *
 * ⚠️ 代价：这个请求要 1–2 秒（读音频 + 归一化 + 讯飞 0.4–0.6 秒）。
 *    旧注释说「一次讯飞评测实测 9.8 秒」是**帧按实时节奏喂**那个版本的结论，已不成立。
 *    云托管 callContainer 的单次上限是 15 秒，余量充足。
 *
 * ⚠️ 返回的 status 可能是 'scored'（正常路径或幂等命中），这时 result 已经在了。
 */
export function submitReading(
  articleId: string,
  audioKey: string,
  audioUrl?: string,
  /**
   * ⭐ 是否公开这次录音（「卡片之外的入口」能不能听到）—— 默认 **false**。
   * ⚠️ 提交时**不问**用户，统一按默认私密落库；结果页那个「允许公众收听」
   *    ⚠️ 录音**默认不公开**（用户 2026-12-09 纠正）：公开详情不下发 audio。
   */
  attemptId = '',
): Promise<SubmissionStatusResponse> {
  return request<SubmissionStatusResponse>('/api/user/submissions', {
    method: 'POST',
    // ⚠️ audioUrl 一并带上：服务端读音频本来要靠「开放接口服务」，
    //    而它在 dev 环境实测没生效 —— 给了签名地址就不必依赖它。
    //    服务端会严格校验（桶必须是我们的、对象必须等于 audioKey）。
    //    ⚠️ 服务端会把它**存进库里**：打分在后台跑，那时已经没有请求上下文了。
    /**
     * ⚠️⚠️ `attemptId` 是**幂等键**（服务端必填，见 db/schema.ts）：
     *    同一次录音重试提交时必须传**同一个值** —— 这样服务端能认出"这是刚才那一次"，
     *    返回同一个 submissionId，既不多扣能量也不重复计分。
     *    这里给它一个缺省空串只是为了让调用方显式想起它；服务端会拒绝空值（400）。
     */
    // ⚠️ **不再传 scheduleDate**（2026-09 删）：这次挑战归哪一天由服务端受理时取它的今天。
    data: { articleId, audioKey, audioUrl, attemptId },
  })
}

/**
 * ⭐ 轮询打分状态。
 *
 * ⚠️ 用默认的 12 秒预算就够了 —— 这个请求正常情况下是**毫秒级**的
 *    （读一行记录而已）。它只在「服务端发现上次的打分进程死了、就地重跑」
 *    那一种情况下才会变慢；即便那次请求超时，下一轮轮询也能拿到结果。
 */
export function fetchSubmissionStatus(submissionId: string): Promise<SubmissionStatusResponse> {
  return request<SubmissionStatusResponse>('/api/user/submissions/' + submissionId)
}

/**
 * ⭐ 一次挑战的**公开**结果 —— 走开放路径，不需要登录、也不校验归属。
 *
 * ⚠️ 结果页**只有这一条取数路径**（本人和访客同一份）：响应里有结果、录音地址
 *    和 owner.id；「是不是本人」由端侧拿 owner.id 跟自己的 userInfo.id 比。
 *    ⭐ 录音地址**无条件给** —— 从挑战详情分享卡片进来的都能听（链接即凭据）。
 * ⚠️ 路径不在 /api/user 下面：那条路径上全是鉴权中间件（见服务端 routes/public.ts）。
 */

/**
 * ⭐ **个人主页** —— 按用户 id 取一份，公开路径、不需要登录。
 *
 * ⚠️ 内容对所有人一样；按「看的人」变的只有 isSelf / isFollowing / weekly.viewer。
 *    本人不画关注按钮、也不画「你」那条线（见服务端 routes/public.ts）。
 */
export function fetchUserProfile(userId: number): Promise<UserProfileResponse> {
  return request<UserProfileResponse>('/api/profile/' + userId)
}

/** ⭐ 关注 / 取关（2026-12-25）—— 两个都是幂等写，响应里的 followerCount 是写后的权威值。 */
export function followUser(userId: number): Promise<FollowStateResponse> {
  return request<FollowStateResponse>('/api/user/follows/' + userId, { method: 'PUT' })
}

export function unfollowUser(userId: number): Promise<FollowStateResponse> {
  return request<FollowStateResponse>('/api/user/follows/' + userId, { method: 'DELETE' })
}

/**
 * ⭐ **站内通知**（prd §7.13）—— 三条都在鉴权的 `/api/user/notifications` 下。
 *
 * · `fetchNotifications(cursor)` 列表（倒序，游标 = 上一页最后一条 id）+ 未读数；
 * · `fetchNotificationUnreadCount()` 只要未读数（用户面板菜单入口用）；
 * · `markNotificationsRead({ ids })` / `{ all: true }` 标已读，回来的是权威未读数。
 */
export function fetchNotifications(cursor?: number | null, limit = 20): Promise<NotificationListResponse> {
  const parts: string[] = ['limit=' + limit]
  if (cursor !== undefined && cursor !== null) parts.push('cursor=' + cursor)
  return request<NotificationListResponse>('/api/user/notifications?' + parts.join('&'))
}

export function fetchNotificationUnreadCount(): Promise<NotificationUnreadResponse> {
  return request<NotificationUnreadResponse>('/api/user/notifications/unread-count')
}

export function markNotificationsRead(input: {
  ids?: number[]
  all?: boolean
}): Promise<NotificationReadResponse> {
  return request<NotificationReadResponse>('/api/user/notifications/read', {
    method: 'POST',
    data: input,
  })
}

/**
 * ⭐ 单取一段录音的**可播地址** —— 「我的挑战」列表里那个播放按钮。
 *
 * ⚠️ 走**开放路径**（与 /api/challenge/:sid 同一条口径）：不做用户鉴权、
 *    ⚠️ 音频**默认不公开**（用户 2026-12-09 纠正：公开的本质是用户选择）——
 * ⚠️ 地址会过期，所以不能缓存、也不能提前批量取：每一步都按用户真正点下去
 *    那一下来。云端第一次播放可能在服务端转一次码，转好的副本会留在对象存储里。
 */
export function fetchSubmissionAudio(submissionId: string): Promise<SubmissionAudioResponse> {
  /** ⚠️ 别人的录音默认听不到（服务端只放行本人）；这个接口只给本人那几条路用 */
  return request<SubmissionAudioResponse>('/api/challenge/' + submissionId + '/audio')
}

/**
 * ⭐ **排行榜卡片的点听**（公开）—— 取这条**参与记录**被采纳那一份录音的可播地址。
 *
 * ⚠️ 这是「录音默认不公开」的例外（2026-12-18 用户定「参与者可以点击收听」）：
 *    只对**排行榜上被采纳的录音**开放；不是用 submission id 去要别人的成绩单录音
 *    （那条路 `/api/challenge/{sid}/audio` 仍只有本人能取）。
 * ⚠️ 地址每次现取（会过期），不要缓存成永久链接。
 */
export function fetchParticipationAudio(participationId: string): Promise<SubmissionAudioResponse> {
  return request<SubmissionAudioResponse>(
    '/api/participation/' + encodeURIComponent(participationId) + '/audio',
  )
}
