/**
 * 小程序端配置 —— 三个环境，按运行形态**自动分流**。
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │  模拟器（开发者工具）       → local  → 本机 Docker           │
 *   │  真机调试 / 预览（开发版）   → dev    → 云托管 dev 环境       │
 *   │  体验版 / 正式版             → prod   → 云托管 prod 环境      │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * ⚠️⚠️ 本文件里**不允许出现任何字面量部署坐标**（环境 ID / 服务名 / 地址）。
 *     它们全部由 esbuild 在**构建时**注入，来源是根目录 .env 的 MP_* 变量
 *     （或 CI 里的同名环境变量），见 apps/miniprogram/build.mjs 的 define。
 *
 *     为什么不能硬编码：小程序**没有运行时环境变量**（没有 process.env），
 *     值必须在构建时烘进包里 —— 但「必须构建时确定」不等于「必须写在源码里」。
 *     硬编码的代价是：改环境要改源码、局域网 IP 会绑死在某个人的机器上、
 *     也无法在多环境 CI 里复用同一份代码。
 *
 * ⚠️ 本地调试最常见的坑：**系统代理**。
 *     开发者工具是 Chromium 内核会走系统代理；而 Clash 这类规则代理
 *     **能转发外网、却拒绝转发本地地址**（回 empty reply），
 *     表现为「curl 能通、工具连不上」。
 *     查法：scutil --proxy
 *     修法：开发者工具 → 设置 → 代理设置 → 不使用代理
 *     ⚠️ curl 默认不读 macOS 系统代理，所以「curl 能通」不能作为证据。
 */

// ----------------------------------------------------------------
// 构建时注入的配置（值来自根目录 .env，见 build.mjs）
// ⚠️ 这些 declare 只参与类型检查，运行时早被 esbuild 替换成字面量了。
//    不要 import 它们，也不要给它们赋值。
// ----------------------------------------------------------------
import { COPY } from './copy/zh-CN'
import { resolveEnvFor, type EnvName } from './lib/env-routing'
declare const __MP_LOCAL_API_URL__: string
declare const __MP_DEV_ENV_ID__: string
declare const __MP_PROD_ENV_ID__: string
declare const __MP_CLOUD_SERVICE__: string
declare const __MP_BUILD_TIME__: string
declare const __MP_SHARE_FONT_URL_DEV__: string
declare const __MP_SHARE_FONT_URL_PROD__: string

export type { EnvName } from './lib/env-routing'

export interface EnvConfig {
  /** API 传输通道：'http' = wx.request 打 httpUrl；'container' = wx.cloud.callContainer */
  transport: 'http' | 'container'
  /** http 通道的基地址；container 通道为空（那条通道不拼 url） */
  httpUrl: string
  /**
   * ⚠️ 这里**曾经**有过一个 mediaUrl（标准音的媒体域名），已经删掉。
   *    原因是它解决错了问题：container 模式下 API 不拼 URL，
   *    但那不代表要走「给服务端配一个域名」这条路 ——
   *    标准音进了**云开发对象存储**，客户端用 wx.cloud.getTempFileURL 换地址即可，
   *    连 downloadFile 合法域名都不用配。
   *    见 apps/miniprogram/src/lib/audio/standard.ts。
   */
  /**
   * 云托管环境 ID。
   * ⭐ 它同时服务两件事：① callContainer 的通道 ② 对象存储（wx.cloud.init + uploadFile）。
   *    所以即使是 local 模式（API 打本机）也要有值 —— 否则音频直传不可用。
   */
  cloudEnvId: string
}

/**
 * 云托管服务名 —— 三个环境**同名**（各环境内独立）。
 * 必须与控制台「服务管理 → 服务列表」里的名字完全一致，否则报 -601031。
 */
export const CLOUD_SERVICE = __MP_CLOUD_SERVICE__


const ENVS: Record<EnvName, EnvConfig> = {
  // 本机 Docker。API 走 wx.request；文件仍走 dev 的对象存储。
  // 本机 Docker。API 走 wx.request；文件仍走 dev 的对象存储。
  local: { transport: 'http', httpUrl: __MP_LOCAL_API_URL__, cloudEnvId: __MP_DEV_ENV_ID__ },

  // 云托管 dev 环境。真机调试 / 预览（开发版）用这个。
  dev: { transport: 'container', httpUrl: '', cloudEnvId: __MP_DEV_ENV_ID__ },

  // 云托管 prod 环境。体验版与正式版都用这个。
  prod: { transport: 'container', httpUrl: '', cloudEnvId: __MP_PROD_ENV_ID__ },
}

// ----------------------------------------------------------------
// 自动分流
// ----------------------------------------------------------------

/** 运行平台：模拟器里是 'devtools'，真机是 'ios' / 'android' */
function detectPlatform(): string {
  try {
    const info = wx.getDeviceInfo?.()
    if (info?.platform) return info.platform
  } catch {
    /* 老基础库没有 getDeviceInfo，退回下面 */
  }
  try {
    return wx.getSystemInfoSync().platform
  } catch {
    return 'unknown'
  }
}

/**
 * ⭐ 当前运行的**微信基础库版本**（形如 '3.7.1'）。
 *
 * ⚠️⚠️ 为什么必须把它拿出来：真机上「云托管通道不通」的报错是
 *    **「undefined is not an object」** —— 一句话里看不出任何与版本有关的线索，
 *    而官方排查指引里这条正是「基础库低于 2.23.0」（callContainer 要 2.23.0+）。
 *    所以任何云通道的失败信息都要把版本号带上，否则只能靠猜。
 *
 * ⚠️ 拿不到就返回 '未知'，绝不抛 —— 一个诊断值不该把启动流程带崩。
 *    getAppBaseInfo 要 2.20.1+，老基础库退回 getSystemInfoSync（会打废弃警告）。
 */
function detectSdkVersion(): string {
  try {
    const info = wx.getAppBaseInfo?.()
    if (info?.SDKVersion) return info.SDKVersion
  } catch {
    /* 老基础库没有 getAppBaseInfo，退回下面 */
  }
  try {
    return wx.getSystemInfoSync().SDKVersion || COPY.messages.common.unknown
  } catch {
    return COPY.messages.common.unknown
  }
}

/**
 * 小程序版本形态（基础库 1.9.6+）：
 *   'develop' 开发版 —— 真机调试、预览
 *   'trial'   体验版
 *   'release' 正式版
 */
function detectEnvVersion(): string {
  try {
    return wx.getAccountInfoSync().miniProgram.envVersion
  } catch {
    return 'develop'
  }
}

/**
 * 线上小程序版本号（正式版 / 体验版由平台返回；开发版为空字符串）。
 * ⚠️ 拿不到就返回空字符串，绝不抛 —— 一个展示字段不该把启动流程带崩。
 */
function detectMiniProgramVersion(): string {
  try {
    return wx.getAccountInfoSync().miniProgram.version || ''
  } catch {
    return ''
  }
}

/**
 * ⭐⭐ **自动分流规则**（用户 2026-12-29 定）：
 *
 *    模拟器              ⇒ **local**（本机 mock，不碰钱）
 *    真机调试 / 预览     ⇒ **dev**（开发环境）
 *    体验版（trial）     ⇒ **prod**（新正式环境）
 *    正式版（release）   ⇒ **prod**（新正式环境）
 *
 * ⚠️ 体验版的测试成绩会写入正式库，不要拿体验版跑批量测试数据。
 * ⚠️ 代价：微信消息推送一个 AppID 只能指一个环境，
 *    所以推送的目标环境要和"你主要用哪个版本测"对齐。
 */
function resolveEnv(): EnvName {
  return resolveEnvFor(detectPlatform(), detectEnvVersion())
}

/**
 * 手动强制指定环境。
 * 默认 null = 按上面的规则自动分流。
 * 需要临时验证某个环境时改这里，例如强制 'prod'。
 */
export const ENV_OVERRIDE: EnvName | null = null

export const ENV: EnvName = ENV_OVERRIDE ?? resolveEnv()


// ----------------------------------------------------------------
// 派生值（其余模块只 import 这些）
// ----------------------------------------------------------------

const active = ENVS[ENV]

export const TRANSPORT = active.transport
export const BASE_URL = active.httpUrl
export const CLOUD_ENV_ID = active.cloudEnvId

/** ⭐ 分享卡画布共享字体的 fileID（tools/deploy-cloud.mjs 上传后自动写入 .env，再由 build define 注入） */
export const SHARE_FONT_URL = ENV === 'prod' ? __MP_SHARE_FONT_URL_PROD__ : __MP_SHARE_FONT_URL_DEV__


// ----------------------------------------------------------------
// 诊断信息（自检页展示，避免「到底连的哪儿」靠猜）
// ----------------------------------------------------------------

export const PLATFORM = detectPlatform()
export const ENV_VERSION = detectEnvVersion()

/** ⭐ 微信基础库版本 —— 云通道报错时必须一起报出来（见 detectSdkVersion 的说明） */
export const SDK_VERSION = detectSdkVersion()

/** 线上小程序版本号（正式版 / 体验版有值，开发版为空字符串） */
export const MP_VERSION = detectMiniProgramVersion()

/** 本次构建的时刻（ISO 字符串）—— 报告里带上，避免分不清跑的是哪一版 */
export const BUILD_TIME = __MP_BUILD_TIME__

/** 当前请求实际打到哪儿，一句话说清 */
export const TARGET =
  TRANSPORT === 'container'
    ? `callContainer → ${CLOUD_ENV_ID} / ${CLOUD_SERVICE}`
    : BASE_URL

// ----------------------------------------------------------------
// 广告（微信流量主）
// ----------------------------------------------------------------

/**
 * ⭐ 激励视频广告位 id（流量主后台 → 广告位管理 → 激励式广告）。
 *
 * ⚠️ 与商品价格**故意相反**：价格必须落库（运营要随时能调），而广告位 id 是
 *    "建好就基本不动"的配置 ⇒ 写在这里、跟版本发布走就够了。
 *    ⚠️ 但它**不是密钥**：广告位 id 暴露在客户端是正常的（只能用于展示，
 *    收益结算挂在我们的流量主账号上，别人拿到也没法把钱拿走）。
 *
 * ⚠️⚠️ **广告位 id 与账号是绑定的**：换主体 / 换小程序 = 这个 id 作废，
 *    届时这里要改（值见 prd §7.7 与 docs/research/rewarded-ad-channel.md）。
 */
export const AD_UNIT_ID = 'adunit-04750c1a391e3d72'
