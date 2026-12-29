/**
 * ⭐ **分享卡的小程序码 → 本地临时文件**（战绩卡 §7.11a / 金句卡 §7.11b）。
 *
 * 服务端给的是 base64 图片；canvas 的图片加载器**不认 data URI**，
 * 所以必须先落到 `wx.env.USER_DATA_PATH` 下的文件，再把文件路径交给 canvas。
 *
 * ⚠️ 会话级缓存：同一条战绩反复分享不重复下载 / 落盘。
 * ⚠️ 码里不带语音授权（录音默认不公开）；服务端 `is_hyaline:true`，拿到的是**透明底 PNG**。
 * ⚠️ 文件名只用 id（参与 24 位 / 句子 16 位十六进制），不含用户输入 —— 没有路径拼接风险。
 */
import { ARTICLE_ID_LENGTH } from '@jushuo/shared'

import { fetchArticleWxacode, fetchParticipationWxacode } from './api/client'
import { COPY } from '../copy/zh-CN'

const cache = new Map<string, string>()
/** 金句卡的码单独一张表：键是 `article:<id>`，与战绩卡的参与 id 不会撞 */
const articleCache = new Map<string, string>()

function writeBase64(filePath: string, base64: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(),
      fail: (err) => reject(new Error(err?.errMsg || COPY.messages.lib.shareQr.fail)),
    })
  })
}

/**
 * 取（必要时生成）这条战绩的小程序码本地路径。
 * @throws 生成 / 落盘失败时抛人话（页面弹「暂时不能分享」并带原因）
 */
export async function ensureShareQrFile(participationId: string, audio = false): Promise<string> {
  const id = String(participationId ?? '').trim()
  if (!id) throw new Error(COPY.messages.lib.shareQr.ensureShareQrFile)
  /** ⚠️ 缓存键 = id + 是否带语音 + 透明底版本：两种码是两张不同的图 */
  const key = id + (audio ? ':audio' : ':plain') + ':hyaline'
  const hit = cache.get(key)
  if (hit) {
    /** 缓存路径可能在系统清理 / 换设备后已经不存在：先探一下，别把死路径交给 canvas */
    try {
      wx.getFileSystemManager().accessSync(hit)
      return hit
    } catch {
      cache.delete(key)
    }
  }

  const { base64 } = await fetchParticipationWxacode(id, audio)
  if (!base64) throw new Error(COPY.messages.common.wxacodeEmpty)
  const filePath = wx.env.USER_DATA_PATH + '/share-qr-' + id + (audio ? '-audio' : '') + '.png'
  await writeBase64(filePath, base64)
  cache.set(key, filePath)
  return filePath
}
/**
 * 取（必要时生成）**这一句**的小程序码本地路径（prd §7.11b）。
 * path = `pages/index/index?articleId=<id>` ⇒ 扫码 / 点图片入口都回到这一句。
 *
 * ⚠️ 缓存键带 `article:` 前缀：与战绩卡的参与 id 是两套地址，别互相命中。
 * ⚠️ 缓存路径可能被系统清理：先 access 一下，死路径就重新下载。
 */
export async function ensureArticleQrFile(articleId: string): Promise<string> {
  const id = String(articleId ?? '').trim()
  /** ⚠️ 文件名只用句子 id（16 位十六进制），不含用户输入 —— 没有路径拼接风险 */
  if (!new RegExp('^[0-9a-f]{' + ARTICLE_ID_LENGTH + '}$').test(id)) throw new Error(COPY.messages.lib.shareQr.ensureArticleQrFile)

  const key = 'article:' + id
  const hit = articleCache.get(key)
  if (hit) {
    try {
      wx.getFileSystemManager().accessSync(hit)
      return hit
    } catch {
      articleCache.delete(key)
    }
  }

  const { base64 } = await fetchArticleWxacode(id)
  if (!base64) throw new Error(COPY.messages.common.wxacodeEmpty)
  const filePath = wx.env.USER_DATA_PATH + '/share-qr-article-' + id + '.png'
  await writeBase64(filePath, base64)
  articleCache.set(key, filePath)
  return filePath
}
