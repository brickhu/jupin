/**
 * ⭐ **战绩卡的小程序码 → 本地临时文件**（prd §7.11a）。
 *
 * 服务端给的是 base64 图片；canvas 的图片加载器**不认 data URI**，
 * 所以必须先落到 `wx.env.USER_DATA_PATH` 下的文件，再把文件路径交给 canvas。
 *
 * ⚠️ 会话级缓存：同一条战绩反复分享不重复下载 / 落盘。
 * ⚠️ 码里不带语音授权（录音默认不公开）；服务端 `is_hyaline:true`，拿到的是**透明底 PNG**。
 * ⚠️ 文件名只用参与 id（24 位十六进制），不含用户输入 —— 没有路径拼接风险。
 */
import { fetchParticipationWxacode } from './api/client'

const cache = new Map<string, string>()

function writeBase64(filePath: string, base64: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(),
      fail: (err) => reject(new Error(err?.errMsg || '小程序码写入失败')),
    })
  })
}

/**
 * 取（必要时生成）这条战绩的小程序码本地路径。
 * @throws 生成 / 落盘失败时抛人话（页面弹「暂时不能分享」并带原因）
 */
export async function ensureShareQrFile(participationId: string, audio = false): Promise<string> {
  const id = String(participationId ?? '').trim()
  if (!id) throw new Error('这条战绩没有地址，生成不了小程序码')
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
  if (!base64) throw new Error('小程序码是空的')
  const filePath = wx.env.USER_DATA_PATH + '/share-qr-' + id + (audio ? '-audio' : '') + '.png'
  await writeBase64(filePath, base64)
  cache.set(key, filePath)
  return filePath
}
