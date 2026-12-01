/**
 * ⭐ 预加载标准音：当前在 S1 时把 S2 的音频提前下下来，S2 时准备 S3……
 *
 * ⚠️ 为什么不用播放器预加载：全站共用一个 InnerAudioContext，给它设下一句的
 *    src 会把当前这一句顶掉。这里只**下字节**（云文件走 wx.cloud.downloadFile，
 *    本机/相对路径走 wx.downloadFile），把网络与 CDN 缓存暖热；
 *    真正播放时仍然由播放器自己取。
 * ⚠️ 失败一律静默：预加载是优化，不该冒泡成错误。
 */
import { CLOUD_ENV_ID, BASE_URL } from '../../config'

const done = new Set<string>()
const inflight = new Map<string, Promise<void>>()

function resolveUrl(src: string): string {
  if (src.startsWith('/')) return String(BASE_URL || '').replace(/\/+$/, '') + src
  return src
}

function taskOf(src: string): Promise<void> {
  const hit = inflight.get(src)
  if (hit) return hit
  const task = (async () => {
    try {
      if (/^cloud:\/\//.test(src)) {
        /** 云存储 fileID：走云开发通道，不需要配 downloadFile 域名 */
        const r = await wx.cloud.downloadFile({ config: { env: CLOUD_ENV_ID }, fileID: src })
        if (r.statusCode === 200) done.add(src)
        return
      }
      const url = resolveUrl(src)
      if (!/^https?:\/\//.test(url)) return
      await new Promise<void>((resolve, reject) => {
        wx.downloadFile({
          url,
          success: (res) => (res.statusCode === 200 ? resolve() : reject(new Error(String(res.statusCode)))),
          fail: reject,
        })
      })
      done.add(src)
    } catch {
      /* 预加载失败：不影响正常播放 */
    } finally {
      inflight.delete(src)
    }
  })()
  inflight.set(src, task)
  return task
}

export function preloadAudio(src: string | null | undefined): void {
  if (!src || done.has(src)) return
  void taskOf(src)
}

/** ⭐ 可等待的预加载：首屏放行前等它（最多 8s，失败也放行） */
export function preloadAudioNow(src: string | null | undefined): Promise<void> {
  if (!src || done.has(src)) return Promise.resolve()
  return Promise.race([taskOf(src), new Promise<void>((resolve) => setTimeout(resolve, 8000))])
}
