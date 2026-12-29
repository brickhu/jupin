/**
 * ⭐ **金句卡的本地文件管理**（prd §7.11b 第 8 条）。
 *
 * 为什么需要它：分享卡**只在兜底路径**才写 `USER_DATA_PATH`（首选是微信托管的临时文件），
 * 但兜底那条会一直写盘 —— 不管理就会越攒越多（本地用户文件总配额只有 10MB）。
 *
 * 规则：
 *   · 按句命名 `quote-card-<articleId>.jpg`，同句只留一份（覆盖）；
 *   · **最多 2 张**（当前句 + 上一句），写第三张前删最旧；
 *   · 分享面板打开期间（in-use）**不删**，面板关掉后释放；
 *   · `prune`：删 24 小时前的旧图；总量超过 ~8MB 时从最旧的开始删。
 *
 * ⚠️ 只碰 `quote-card-*.jpg`：战绩卡的 `share-card-latest.jpg` 不归这里管。
 * ⚠️ wx 全部延迟取（不在模块顶层），测试可以塞假 fs。
 */

import { ARTICLE_ID_LENGTH } from '@jushuo/shared'
import { COPY } from '../copy/zh-CN'

const PREFIX = 'quote-card-'
const SUFFIX = '.jpg'
/** 留当前句 + 上一句 */
const MAX_FILES = 2
/** 一天前的图可以清掉 */
const TTL_MS = 24 * 60 * 60 * 1000
/** USER_DATA_PATH 配额 10MB；超过这个就先清旧的 */
const SOFT_LIMIT = 8 * 1024 * 1024

interface QuoteFile {
  name: string
  path: string
  /** 毫秒；拿不到当 0（最旧） */
  mtime: number
  size: number
}

/** 正在被系统分享面板读的文件：不许删 */
const inUse = new Set<string>()

function dirPath(): string {
  return String(wx.env.USER_DATA_PATH || '')
}

function fs(): WechatMiniprogram.FileSystemManager {
  return wx.getFileSystemManager()
}

/** 当前所有的金句卡文件（按时间从旧到新） */
export function listQuoteCardFiles(): QuoteFile[] {
  const dir = dirPath()
  if (!dir) return []
  let names: string[] = []
  try {
    names = fs().readdirSync(dir) as string[]
  } catch {
    return []
  }
  const out: QuoteFile[] = []
  for (const name of names) {
    if (!name.startsWith(PREFIX) || !name.endsWith(SUFFIX)) continue
    const path = dir + '/' + name
    let st: { size?: number; lastModifiedTime?: number }
    try {
      st = fs().statSync(path) as unknown as { size?: number; lastModifiedTime?: number }
    } catch {
      /** 读不到 stat 的文件当不存在（多半已经被删） */
      continue
    }
    out.push({
      name,
      path,
      /** ⚠️ lastModifiedTime 单位是**秒** */
      mtime: Number(st?.lastModifiedTime) * 1000 || 0,
      size: Number(st?.size) || 0,
    })
  }
  return out.sort((a, b) => a.mtime - b.mtime)
}

function unlinkQuiet(path: string): void {
  try {
    fs().unlinkSync(path)
  } catch {
    /* 已经不在了：目标达成，不报错 */
  }
  inUse.delete(path)
}

/** 从最旧的开始删，直到不超过 max 张 */
function trimTo(max: number): void {
  let files = listQuoteCardFiles()
  while (files.length > max) {
    const oldest = files.find((f) => !inUse.has(f.path))
    /** 全都在用（正在分享）：这一轮先不删，等面板关掉后下次生成再清 */
    if (!oldest) break
    unlinkQuiet(oldest.path)
    files = listQuoteCardFiles()
  }
}

/**
 * 清理过期 / 超量的旧图。生成前跑一次即可（不必每次启动都扫）。
 * @param now 便于测试注入
 */
export function pruneQuoteCardFiles(now: number = Date.now()): void {
  const files = listQuoteCardFiles()
  let total = 0
  for (const file of files) {
    if (now - file.mtime > TTL_MS && !inUse.has(file.path)) {
      unlinkQuiet(file.path)
      continue
    }
    total += file.size
  }
  if (total <= SOFT_LIMIT) return
  for (const file of files) {
    if (total <= SOFT_LIMIT) break
    if (inUse.has(file.path)) continue
    total -= file.size
    unlinkQuiet(file.path)
  }
}

/** 把一张兜底导出的 base64 写到按句命名的文件，返回路径 */
export function writeQuoteCardFile(articleId: string, base64: string): string {
  const id = String(articleId ?? '').trim()
  /** ⚠️ 文件名只能用句子 id（16 位十六进制）—— 挡住任何路径拼接 */
  if (!new RegExp('^[0-9a-f]{' + ARTICLE_ID_LENGTH + '}$').test(id)) throw new Error(COPY.messages.lib.shareCardFiles.writeQuoteCardFile)
  const dir = dirPath()
  if (!dir) throw new Error(COPY.messages.lib.shareCardFiles.writeQuoteCardFile2)
  const path = dir + '/' + PREFIX + id + SUFFIX
  unlinkQuiet(path)
  fs().writeFileSync(path, base64, 'base64')
  trimTo(MAX_FILES)
  return path
}

/** 系统分享面板正在读这个文件 ⇒ 不许删 */
export function markQuoteCardInUse(path: string): void {
  if (path) inUse.add(path)
}

/** 面板关掉 / 分享结束 */
export function releaseQuoteCardInUse(path: string): void {
  if (path) inUse.delete(path)
}
