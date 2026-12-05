/**
 * ⭐⭐ **队列快照（本机）** —— "上次刷到哪、队列里还有哪些"（用户 2026-12-05 定）。
 *
 * 为什么要它：主流播放器**不会每次打开都从远程拉**。打开先把上次的队列铺上
 * （零等待），后台再按新的 `seed` 追加一批新句 —— 而且**只追加、不替换**
 * （用户明确不接受"看到一半被换掉"）。
 *
 * 存什么：
 *   · `cards`：最近的一段队列（最多 40 条，够回看，也控体积）
 *   · `seed` / `cursor`：上次的会话标识与游标（新批次要换新 seed，cursor 只用于续页）
 *   · `at`：写入时间（超过 24h 就不恢复了 —— 那批内容已经旧了）
 *
 * ⚠️ 只存**卡片本身**（ArticleCard），不存播放位置：位置由页面实例自己掌握，
 *    冷启动落在新批次首条（用户 2026-12-05 定）。
 * ⚠️ 体积：40 条 ≈ 20KB，storage 完全放得下；读写都 try 住，失败就当没有。
 */
import type { ArticleCard } from '@jushuo/shared'

const KEY = 'jushuo.playlist.queue.v1'
/** 恢复上限：太多会把冷启动拖慢 */
const MAX_KEEP = 40
/** 超过这个时间就不恢复了（内容与推荐都旧了） */
const TTL_MS = 24 * 60 * 60 * 1000

export interface SavedQueue {
  cards: ArticleCard[]
  seed: string
  cursor: string
  at: number
}

export function saveQueue(q: { cards: ArticleCard[]; seed: string; cursor: string }): void {
  try {
    const payload: SavedQueue = {
      cards: q.cards.slice(-MAX_KEEP),
      seed: q.seed,
      cursor: q.cursor,
      at: Date.now(),
    }
    wx.setStorageSync(KEY, payload)
  } catch {
    /* 存不下不影响浏览 */
  }
}

export function loadQueue(): SavedQueue | null {
  try {
    const raw = wx.getStorageSync(KEY) as SavedQueue | string | null | undefined
    if (!raw) return null
    const q = typeof raw === 'string' ? (JSON.parse(raw) as SavedQueue) : raw
    if (!q || !Array.isArray(q.cards) || q.cards.length === 0) return null
    if (!q.at || Date.now() - q.at > TTL_MS) return null
    return q
  } catch {
    return null
  }
}

/**
 * ⭐ **新一轮的 seed**：会话级（不是天级）。
 * 冷启动生成一次 → 整轮队列稳定可复现；下次冷启动换一个 → "每次打开是新的一批"。
 */
export function newSeed(): string {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}
