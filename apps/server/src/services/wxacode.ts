/**
 * ⭐⭐ **小程序码生成**（`wxacode.get`）—— 分享卡上那个码的唯一来源：
 *   · 战绩卡：`pages/index/index?participation=<id>`；
 *   · 金句卡：`pages/index/index?articleId=<id>`（prd §7.11b）。
 *
 * 为什么必须服务端做：这个接口要用 `WX_APPID` / `WX_SECRET` 换 access_token，
 * 凭证只能待在服务端（见 `services/wx-access-token.ts`）。客户端只拿 base64 图片。
 *
 * ⚠️⚠️ `path` 是**扫码后进入的页面路径**，可以带 query —— 这里固定成
 *    `pages/index/index?participation=<id>`（带语音分享时多一个 `&audio=true`）：
 *    · `participation` ⇒ 打开哪一条战绩（回流弹层的数据），同时**不自动播**；
 *    · `audio=true` ⇒ 公开详情下发 audio，回流弹层显示声波。
 *
 * ⚠️ 这个接口有**总量上限**（10 万个），所以按 path 缓存：
 *    同一条战绩被反复分享，不该每次都再生成一张。
 * ⚠️ 缓存只在进程内 —— 重启后重新生成一张是可以接受的代价（而不是把图片塞进库）。
 */
import { articleSharePath, participationSharePath } from '@jushuo/shared'

import { getAccessToken } from './wx-access-token'

const API = 'https://api.weixin.qq.com/wxa/getwxacode'

/** 缓存多久：小程序码本身不随战绩变化（path 固定），一天足够 */
const TTL_MS = 24 * 60 * 60 * 1000
/** 最多缓存多少条（防内存无界） */
const MAX_ENTRIES = 300

const cache = new Map<string, { at: number; base64: string }>()

/** 微信 token 失效的三个错误码（与 wx-access-token 一致；只在这些上面重试一次） */
const TOKEN_ERRORS = new Set([40001, 40003, 42001])

/** ⭐ 分享卡上的小程序码地址 —— 这个字符串是**契约**，改动前先看 prd §7.11a */
export function wxacodePathOf(participationId: string, withAudio = false): string {
  /** ⚠️ 带语音分享时 path 多一个 audio=true（公开详情据此下发 audio） */
  return participationSharePath(participationId, withAudio)
}

/**
 * ⭐ **金句卡上的小程序码地址**（prd §7.11b）—— 扫码 / 点图回到首页并锁到这一句。
 * ⚠️ 与战绩卡那条不是同一个语义：这里没有 participation，也就不弹回流浮层。
 */
export function wxacodePathOfArticle(articleId: string): string {
  return articleSharePath(articleId)
}

function trimCache(): void {
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/**
 * 生成（或命中缓存）一张小程序码，返回图片的 base64。
 *
 * ⚠️ 失败时抛的是**人话**：微信成功回图片二进制、失败回 JSON ——
 *    要看清是哪一种，否则只会得到「生成失败」四个字、什么也查不了。
 */
async function wxacodeForPath(path: string): Promise<string> {
  const hit = cache.get(path)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.base64

  let lastError = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(attempt > 0)
    const res = await fetch(API + '?access_token=' + encodeURIComponent(token), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path,
        width: 430,
        auto_color: false,
        line_color: { r: 0, g: 0, b: 0 },
        /** ⭐ 透明底：卡片上不要再出现一块白底（用户 2026-12-09） */
        is_hyaline: true,
      }),
    })

    const contentType = String(res.headers.get('content-type') ?? '')
    if (res.ok && contentType.startsWith('image/')) {
      const buffer = Buffer.from(await res.arrayBuffer())
      const base64 = buffer.toString('base64')
      cache.set(path, { at: Date.now(), base64 })
      trimCache()
      return base64
    }

    const text = await res.text()
    let errcode = 0
    let errmsg = text.slice(0, 300)
    try {
      const data = JSON.parse(text) as { errcode?: number; errmsg?: string }
      errcode = Number(data.errcode ?? 0)
      errmsg = String(data.errmsg ?? text)
    } catch {
      /* 不是 JSON：保留原文前 300 字，足够定位 */
    }
    lastError = `${errcode || '?'} ${errmsg}`
    /** 只有 token 失效才值得换一张 token 再试；别的错误重试没有意义 */
    if (!TOKEN_ERRORS.has(errcode)) break
  }
  throw new Error('生成小程序码失败：' + lastError)
}

/** 战绩卡的小程序码（参与 id ⇒ `pages/index/index?participation=<id>`） */
export async function wxacodeBase64(
  participationId: string,
  withAudio = false,
): Promise<string> {
  return wxacodeForPath(wxacodePathOf(participationId, withAudio))
}

/** 金句卡的小程序码（句子 id ⇒ `pages/index/index?articleId=<id>`） */
export async function articleWxacodeBase64(articleId: string): Promise<string> {
  return wxacodeForPath(wxacodePathOfArticle(articleId))
}
