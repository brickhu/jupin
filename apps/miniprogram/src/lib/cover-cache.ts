/**
 * ⭐ 句子封面：**本地下载 + 持久缓存**，和句子 meta 一样按会话/存储两层读。
 *
 * 为什么不能直接把远程 URL 交给 `<image>`：
 *   · 封面是句子的一部分，加载一句时就该**等到位**，不能先白一下再补图；
 *   · 云存储 fileID 不能直接进 image，要先换址；本机 `/media` 还要拼 BASE_URL；
 *   · 同一句反复刷到时不该重下（30 天，按 `cacheKey` 失效）。
 *
 * 缓存键 = `cover.cacheKey`（服务端在 key + updatedAt 上算），编辑换图后自动失效。
 */
import type { ArticleCover } from '@jushuo/shared'

import { coverSrcOf } from './cover'
import { COPY } from '../copy/zh-CN'

const CACHE_KEY = 'jushuo.item.cover.v1'
/** 与句子 meta 同一口径：30 天 */
const TTL = 30 * 24 * 60 * 60 * 1000
/** 最多存多少张（一张 ~100–300KB；超出按最旧淘汰） */
const MAX = 60

interface Entry {
  /** 本地持久文件路径 */
  src: string
  /** 下载时的 cacheKey；不一致 = 服务端换过图 */
  key: string
  at: number
}

type MapOf = Record<string, Entry>

function readMap(): MapOf {
  try {
    const raw = wx.getStorageSync(CACHE_KEY)
    return raw && typeof raw === 'object' ? (raw as MapOf) : {}
  } catch {
    return {}
  }
}

function writeMap(map: MapOf): void {
  try {
    wx.setStorageSync(CACHE_KEY, map)
  } catch {
    /* 存不下就只保留内存，不影响阅读 */
  }
}

function exists(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!path) return resolve(false)
    wx.getFileSystemManager().access({
      path,
      success: () => resolve(true),
      fail: () => resolve(false),
    })
  })
}

function saveTemp(tempFilePath: string): Promise<string> {
  try {
    /** FileSystemManager.saveFileSync 返回持久路径；老基础库没有就退回空串 */
    const saved = wx.getFileSystemManager().saveFileSync(tempFilePath)
    return Promise.resolve(saved)
  } catch (err) {
    return Promise.reject(new Error((err as Error).message || COPY.messages.lib.coverCache.saveTemp))
  }
}

/** ⭐ 下载后先让 image 解码一次：<image> 首次挂载时不再从空白解码，减少闪白 */
function warmImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    wx.getImageInfo({
      src,
      success: () => resolve(),
      fail: () => resolve(),
    })
  })
}

function download(url: string, cloud: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    if (cloud) {
      wx.cloud.downloadFile({
        fileID: url,
        success: (r) => resolve(r.tempFilePath),
        fail: (e) => reject(new Error(e.errMsg || COPY.messages.common.coverDownloadFailed)),
      })
      return
    }
    wx.downloadFile({
      url,
      success: (r) => (r.statusCode === 200 ? resolve(r.tempFilePath) : reject(new Error(COPY.messages.lib.coverCache.success + r.statusCode))),
      fail: (e) => reject(new Error(e.errMsg || COPY.messages.common.coverDownloadFailed)),
    })
  })
}

const inflight = new Map<string, Promise<string>>()

/**
 * 保证这句的封面已下载到本地。返回可直接放进 `<image src>` 的本地路径。
 * ⚠️ 失败返回空串（背景图不是关键数据，不能因为一张图把句子判死）。
 */
export function ensureLocalCover(cover: ArticleCover | null | undefined): Promise<string> {
  if (!cover || !cover.url) return Promise.resolve('')
  const cacheKey = cover.cacheKey || cover.url
  const hit = readMap()[cacheKey]
  if (hit && Date.now() - hit.at < TTL) {
    return exists(hit.src).then((ok) => (ok ? hit.src : downloadAndStore(cover, cacheKey)))
  }
  return downloadAndStore(cover, cacheKey)
}

/** 运行环境切换时删掉持久封面文件与索引，防止旧环境图片占空间。 */
export function clearCoverCache(): void {
  try {
    const map = readMap()
    for (const entry of Object.values(map)) {
      if (!entry?.src) continue
      try {
        wx.getFileSystemManager().unlink({ filePath: entry.src, fail: () => {} })
      } catch {
        /* 单张删不掉继续删其余 */
      }
    }
    wx.removeStorageSync(CACHE_KEY)
  } catch {
    /* 清理失败不阻塞启动 */
  }
  inflight.clear()
}

function downloadAndStore(cover: ArticleCover, cacheKey: string): Promise<string> {
  const running = inflight.get(cacheKey)
  if (running) return running
  const task = (async () => {
    try {
      /** ⚠️ 云存储必须用原 fileID 调 wx.cloud.downloadFile；
       *    coverSrcOf 会把 cloud:// 换成 https 临时地址，那个不能当 fileID。 */
      const cloud = cover.kind === 'cloud' && String(cover.url).startsWith('cloud://')
      const src = cloud ? cover.url : await coverSrcOf(cover, 'full')
      if (!src) return ''
      const temp = await download(src, cloud)
      const saved = await saveTemp(temp)
      await warmImage(saved)
      const map = readMap()
      map[cacheKey] = { src: saved, key: cacheKey, at: Date.now() }
      /** 淘汰：超过上限按最旧删，并删盘上文件 */
      const entries = Object.entries(map).sort((a, b) => a[1].at - b[1].at)
      while (entries.length > MAX) {
        const [oldKey, old] = entries.shift()!
        delete map[oldKey]
        wx.getFileSystemManager().unlink({ filePath: old.src, fail: () => {} })
      }
      writeMap(map)
      return saved
    } catch (err) {
      /**
       * ⚠️ 缓存失败不能直接没背景：退回远程地址（云存储给临时 URL / 本机给 http），
       *    至少这一屏能看到图；下次进句子再重试缓存。
       */
      console.warn('[cover] 缓存失败，退回远程地址：' + (err as Error).message)
      return coverSrcOf(cover, 'full').catch(() => '')
    } finally {
      inflight.delete(cacheKey)
    }
  })()
  inflight.set(cacheKey, task)
  return task
}
